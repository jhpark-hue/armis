import pandas as pd
import numpy as np
from scipy import stats
import matplotlib.pyplot as plt
import matplotlib.font_manager as fm
import seaborn as sns
import warnings
from typing import Tuple, Dict, List, Optional
from dataclasses import dataclass
from pathlib import Path

warnings.filterwarnings('ignore')

plt.rcParams['axes.unicode_minus'] = False
sns.set_style("whitegrid")

@dataclass
class ProportionTestResult:
    """비율검정 결과를 저장하는 데이터 클래스"""
    age_group: str
    disease: str
    sr_total: int
    sr_suspected: int
    sr_rate: float
    national_total: int
    national_suspected: int
    national_rate: float
    z_statistic: float
    p_value: float
    ci_lower: float
    ci_upper: float
    rate_difference: float
    effect_size: float
    significance_level: str


class StatisticalAnalyzer:
    """통계 분석을 위한 유틸리티 클래스"""
    
    @staticmethod
    def two_proportion_z_test(x1: int, n1: int, x2: int, n2: int, alpha: float = 0.05) -> Tuple[float, float, Tuple[float, float], float, float, float, str]:
        """
        두 비율 검정 (Two-proportion Z-test)
        
        Args:
            x1: 첫 번째 그룹의 성공 횟수
            n1: 첫 번째 그룹의 총 시행 횟수
            x2: 두 번째 그룹의 성공 횟수
            n2: 두 번째 그룹의 총 시행 횟수
            alpha: 유의수준 (기본값: 0.05)
            
        Returns:
            z_stat, p_value, confidence_interval, p1, p2, effect_size, significance_level
        """
        p1 = x1 / n1
        p2 = x2 / n2
        p_pool = (x1 + x2) / (n1 + n2)
        
        se = np.sqrt(p_pool * (1 - p_pool) * (1/n1 + 1/n2))
        z_stat = (p1 - p2) / se
        p_value = 2 * (1 - stats.norm.cdf(abs(z_stat)))
        
        # 95% 신뢰구간
        se_diff = np.sqrt((p1 * (1 - p1) / n1) + (p2 * (1 - p2) / n2))
        margin_error = 1.96 * se_diff
        ci_lower = (p1 - p2) - margin_error
        ci_upper = (p1 - p2) + margin_error
        
        # 효과크기 계산 (Cohen's h)
        effect_size = 2 * (np.arcsin(np.sqrt(p1)) - np.arcsin(np.sqrt(p2)))
        
        # 유의수준 분류
        abs_z = abs(z_stat)
        if abs_z < 1.96:
            significance_level = "유의하지 않음"
        elif abs_z < 2.58:
            significance_level = "5% 수준 유의"
        elif abs_z < 3.29:
            significance_level = "1% 수준 유의"
        else:
            significance_level = "0.1% 수준 유의"
        
        return z_stat, p_value, (ci_lower, ci_upper), p1, p2, effect_size, significance_level

    @staticmethod
    def interpret_effect_size(cohen_h: float) -> str:
        """Cohen's h 효과크기 해석"""
        abs_h = abs(cohen_h)
        if abs_h < 0.2:
            return "매우 작음"
        elif abs_h < 0.5:
            return "작음"
        elif abs_h < 0.8:
            return "중간"
        else:
            return "큼"

    @staticmethod
    def bonferroni_correction(results: List[ProportionTestResult], alpha: float = 0.05) -> float:
        """본페로니 교정 적용"""
        n_tests = len(results)
        corrected_alpha = alpha / n_tests
        
        print(f"=== 본페로니 교정 결과 ===")
        print(f"총 검정 횟수: {n_tests}")
        print(f"교정된 유의수준: {corrected_alpha:.6f}")
        
        bonferroni_significant = sum(1 for r in results if r.p_value < corrected_alpha)
        general_significant = sum(1 for r in results if r.p_value < alpha)
        
        print(f"본페로니 교정 후 유의한 결과: {bonferroni_significant}개")
        print(f"일반 유의수준(0.05) 기준 유의한 결과: {general_significant}개")
        
        return corrected_alpha


class HealthDataAnalyzer:
    """건강검진 데이터 분석 메인 클래스"""
    
    def __init__(self, data_path: str):
        """
        Args:
            data_path: 분석할 데이터 파일 경로
        """
        self.data_path = Path(data_path)
        self.data = None
        self.results = []
        self.analyzer = StatisticalAnalyzer()
        
    def load_data(self) -> pd.DataFrame:
        """데이터 로드"""
        try:
            if self.data_path.suffix == '.parquet':
                self.data = pd.read_parquet(self.data_path)
            elif self.data_path.suffix == '.csv':
                self.data = pd.read_csv(self.data_path)
            else:
                raise ValueError(f"지원하지 않는 파일 형식: {self.data_path.suffix}")
            
            print(f"데이터 로드 완료: {len(self.data)}건")
            return self.data
        except Exception as e:
            print(f"데이터 로드 오류: {e}")
            raise

    def perform_proportion_tests(self) -> List[ProportionTestResult]:
        """연령대별, 질환별 비율검정 수행"""
        if self.data is None:
            self.load_data()
            
        results = []
        age_groups = sorted(self.data['연령대'].unique())
        diseases = sorted(self.data['질환'].unique())
        
        print("=== 비율검정 수행 중... ===")
        
        for age in age_groups:
            for disease in diseases:
                sr_data = self.data[
                    (self.data['집단'] == 'SR직원') & 
                    (self.data['연령대'] == age) & 
                    (self.data['질환'] == disease)
                ]
                
                national_data = self.data[
                    (self.data['집단'] == '국가평균') & 
                    (self.data['연령대'] == age) & 
                    (self.data['질환'] == disease)
                ]
                
                if len(sr_data) > 0 and len(national_data) > 0:
                    sr_total = sr_data['수검인원'].sum()
                    sr_suspected = sr_data['의심인원'].sum()
                    national_total = national_data['수검인원'].sum()
                    national_suspected = national_data['의심인원'].sum()
                    
                    if self._is_valid_data(sr_total, sr_suspected, national_total, national_suspected):
                        test_result = self._perform_single_test(
                            age, disease, sr_suspected, sr_total, 
                            national_suspected, national_total
                        )
                        results.append(test_result)
        
        self.results = results
        return results

    def _is_valid_data(self, sr_total: int, sr_suspected: int, 
                      national_total: int, national_suspected: int) -> bool:
        """데이터 유효성 검사"""
        return (sr_total > 0 and national_total > 0 and 
                sr_suspected >= 0 and national_suspected >= 0)

    def _perform_single_test(self, age: str, disease: str, 
                           sr_suspected: int, sr_total: int,
                           national_suspected: int, national_total: int) -> ProportionTestResult:
        """단일 비율검정 수행"""
        z_stat, p_value, ci, p_sr, p_national, effect_size, sig_level = \
            self.analyzer.two_proportion_z_test(
                sr_suspected, sr_total, national_suspected, national_total
            )
        
        return ProportionTestResult(
            age_group=age,
            disease=disease,
            sr_total=sr_total,
            sr_suspected=sr_suspected,
            sr_rate=p_sr,
            national_total=national_total,
            national_suspected=national_suspected,
            national_rate=p_national,
            z_statistic=z_stat,
            p_value=p_value,
            ci_lower=ci[0],
            ci_upper=ci[1],
            rate_difference=p_sr - p_national,
            effect_size=effect_size,
            significance_level=sig_level
        )

    def analyze_significant_results(self, alpha: float = 0.05) -> None:
        """유의한 결과 분석 및 출력"""
        if not self.results:
            print("분석할 결과가 없습니다. 먼저 perform_proportion_tests()를 실행하세요.")
            return
            
        corrected_alpha = self.analyzer.bonferroni_correction(self.results, alpha)
        
        print("\n" + "="*80)
        print("Z통계량 해석 가이드")
        print("="*80)
        self._print_interpretation_guide()
        
        significant_results = [r for r in self.results if r.p_value < corrected_alpha]
        
        if significant_results:
            print("\n=== 본페로니 교정 후 유의한 결과 ===")
            for result in significant_results:
                self._print_single_result(result)
        else:
            print("\n=== 본페로니 교정 후 유의한 결과가 없습니다 ===")
            general_significant = [r for r in self.results if r.p_value < alpha]
            
            if general_significant:
                print("\n=== 일반 유의수준(α=0.05)에서 유의한 결과 ===")
                for result in general_significant:
                    self._print_single_result(result)
        
        self._analyze_z_distribution()

    def _print_interpretation_guide(self) -> None:
        """해석 가이드 출력"""
        guide_text = [
            "• Z통계량은 두 비율 차이의 표준화된 척도입니다",
            "• Z = (관찰된 차이 - 기대되는 차이) / 표준오차",
            "• |Z| < 1.96: 유의하지 않음 (p > 0.05)",
            "• 1.96 ≤ |Z| < 2.58: 5% 수준에서 유의 (0.01 < p ≤ 0.05)",
            "• 2.58 ≤ |Z| < 3.29: 1% 수준에서 유의 (0.001 < p ≤ 0.01)",
            "• |Z| ≥ 3.29: 0.1% 수준에서 유의 (p ≤ 0.001)",
            "• Cohen's h 효과크기: 0.2(작음), 0.5(중간), 0.8(큼)"
        ]
        for line in guide_text:
            print(line)
        print("="*80)

    def _print_single_result(self, result: ProportionTestResult) -> None:
        """단일 결과 출력"""
        direction = "높음" if result.rate_difference > 0 else "낮음"
        effect_interpretation = self.analyzer.interpret_effect_size(result.effect_size)
        
        print(f"\n{result.age_group}대 {result.disease}:")
        print(f"  • SR({result.sr_rate:.3f}) vs 국가({result.national_rate:.3f})")
        print(f"  • Z통계량: {result.z_statistic:.3f} (|Z|={abs(result.z_statistic):.3f})")
        print(f"  • 유의수준: {result.significance_level}")
        print(f"  • p-value: {result.p_value:.6f}")
        print(f"  • 효과크기: {result.effect_size:.3f} ({effect_interpretation})")
        print(f"  • 결론: SR직원이 국가평균보다 {direction}")

    def _analyze_z_distribution(self) -> None:
        """Z통계량 분포 분석"""
        print(f"\n=== Z통계량 분포 분석 ===")
        z_ranges = [
            (0, 1.96, "유의하지 않음"),
            (1.96, 2.58, "5% 수준 유의"),
            (2.58, 3.29, "1% 수준 유의"),
            (3.29, float('inf'), "0.1% 수준 유의")
        ]
        
        for min_z, max_z, label in z_ranges:
            if max_z == float('inf'):
                count = sum(1 for r in self.results if abs(r.z_statistic) >= min_z)
            else:
                count = sum(1 for r in self.results 
                          if min_z <= abs(r.z_statistic) < max_z)
            percentage = count / len(self.results) * 100
            print(f"  • {label}: {count}건 ({percentage:.1f}%)")

    def create_summary_tables(self) -> Tuple[pd.DataFrame, pd.DataFrame]:
        """분석 결과 요약표 생성"""
        if not self.results:
            print("분석할 결과가 없습니다.")
            return pd.DataFrame(), pd.DataFrame()
            
        # 질환별 요약표
        disease_summary = self._create_disease_summary()
        
        # 상세 연령대별 표
        detailed_summary = self._create_detailed_summary()
        
        return disease_summary, detailed_summary

    def _create_disease_summary(self) -> pd.DataFrame:
        """질환별 요약표 생성"""
        diseases = list(set(r.disease for r in self.results))
        summary_data = []
        
        for disease in sorted(diseases):
            disease_results = [r for r in self.results if r.disease == disease]
            avg_sr_rate = np.mean([r.sr_rate for r in disease_results])
            avg_national_rate = np.mean([r.national_rate for r in disease_results])
            avg_z_stat = np.mean([r.z_statistic for r in disease_results])
            avg_effect_size = np.mean([r.effect_size for r in disease_results])
            
            is_significant = any(r.p_value < 0.05 for r in disease_results)
            is_bonferroni_significant = any(r.p_value < 0.05/len(self.results) for r in disease_results)
            
            summary_data.append({
                '질환': disease,
                'SR_의심비율': f"{avg_sr_rate:.3f}",
                '국가_의심비율': f"{avg_national_rate:.3f}",
                'Z통계량': f"{avg_z_stat:.3f}",
                '효과크기': f"{avg_effect_size:.3f}",
                '유의성': "본페로니 유의" if is_bonferroni_significant else 
                         "일반 유의" if is_significant else "유의하지 않음",
                '해석': self._get_interpretation(avg_sr_rate, avg_national_rate, is_significant)
            })
        
        return pd.DataFrame(summary_data)

    def _create_detailed_summary(self) -> pd.DataFrame:
        """상세 분석 결과표 생성"""
        detailed_data = []
        corrected_alpha = 0.05 / len(self.results)
        
        for result in sorted(self.results, key=lambda x: (x.age_group, x.disease)):
            significance = ("본페로니" if result.p_value < corrected_alpha else
                          "일반유의" if result.p_value < 0.05 else "유의X")
            
            interpretation = self._get_interpretation(
                result.sr_rate, result.national_rate, result.p_value < 0.05
            )
            
            detailed_data.append({
                '연령대': result.age_group,
                '질환': result.disease,
                'SR_비율': f"{result.sr_rate:.3f}",
                '국가_비율': f"{result.national_rate:.3f}",
                '비율차이': f"{result.rate_difference:.3f}",
                'Z통계량': f"{result.z_statistic:.3f}",
                'p_value': f"{result.p_value:.4f}",
                '효과크기': f"{result.effect_size:.3f}",
                '유의성': significance,
                '해석': interpretation
            })
        
        return pd.DataFrame(detailed_data)

    def _get_interpretation(self, sr_rate: float, national_rate: float, 
                          is_significant: bool) -> str:
        """결과 해석 텍스트 생성"""
        if sr_rate > national_rate:
            return "SR이 유의하게 높음" if is_significant else "SR이 높음(유의X)"
        else:
            return "SR이 유의하게 낮음" if is_significant else "SR이 낮음(유의X)"

    def create_visualizations(self, show_plots: bool = True) -> None:
        """사용자 친화적인 분석 결과 시각화"""
        if not self.results:
            print("시각화할 결과가 없습니다.")
            return
        
        print("\n📊 시각화 분석 결과를 차례대로 출력합니다...")
        
        # 1. 전체 질환별 SR vs 국가평균 비교
        self._plot_disease_comparison(show_plots)
        
        # 2. 연령대별 유의한 질환 개수
        self._plot_age_group_summary(show_plots)
        
        # 3. SR이 높은 질환 TOP 5
        self._plot_top_higher_diseases(show_plots)
        
        # 4. SR이 낮은 질환 TOP 5
        self._plot_top_lower_diseases(show_plots)
        
        # 5. 통계적 유의성 분포
        self._plot_significance_distribution(show_plots)
        
        # 6. 통계적으로 유의한 결과 상세 비교
        self._plot_significant_details(show_plots)
        
        print("\n✅ 모든 시각화가 완료되었습니다!")

    def _plot_disease_comparison(self, show_plots: bool) -> None:
        """질환별 의심환자 비율 비교 막대그래프"""
        print("\n🔍 [그래프 1] 질환별 의심환자 비율 비교")
        
        fig, ax = plt.subplots(figsize=(14, 8))
        
        # 질환별 평균 비율 계산
        disease_comparison = []
        diseases = list(set(r.disease for r in self.results))
        
        for disease in sorted(diseases):
            disease_data = [r for r in self.results if r.disease == disease]
            avg_sr = np.mean([r.sr_rate for r in disease_data])
            avg_national = np.mean([r.national_rate for r in disease_data])
            is_significant = any(r.p_value < 0.05 for r in disease_data)
            
            disease_comparison.append({
                '질환': disease,
                'SR직원': avg_sr,
                '국가평균': avg_national,
                '유의함': is_significant
            })
        
        disease_df = pd.DataFrame(disease_comparison)
        
        # 막대그래프
        x_pos = np.arange(len(disease_df))
        width = 0.35
        
        sr_colors = ['red' if sig else 'lightcoral' for sig in disease_df['유의함']]
        national_colors = ['blue' if sig else 'lightblue' for sig in disease_df['유의함']]
        
        bars1 = ax.bar(x_pos - width/2, disease_df['SR직원'], width, 
                       label='SR직원', color=sr_colors, alpha=0.8)
        bars2 = ax.bar(x_pos + width/2, disease_df['국가평균'], width, 
                       label='국가평균', color=national_colors, alpha=0.8)
        
        ax.set_xlabel('질환', fontsize=12)
        ax.set_ylabel('의심환자 비율', fontsize=12)
        ax.set_title('질환별 의심환자 비율 비교\n(진한 색상: 통계적으로 유의한 차이)', 
                     fontsize=14, fontweight='bold')
        ax.set_xticks(x_pos)
        ax.set_xticklabels(disease_df['질환'], rotation=45, ha='right')
        ax.legend()
        ax.grid(True, alpha=0.3, axis='y')
        
        # 값 표시
        for i, (bar1, bar2) in enumerate(zip(bars1, bars2)):
            height1 = bar1.get_height()
            height2 = bar2.get_height()
            ax.text(bar1.get_x() + bar1.get_width()/2., height1 + 0.001,
                    f'{height1:.3f}', ha='center', va='bottom', fontsize=9)
            ax.text(bar2.get_x() + bar2.get_width()/2., height2 + 0.001,
                    f'{height2:.3f}', ha='center', va='bottom', fontsize=9)
        
        plt.tight_layout()
        if show_plots:
            plt.show()
        plt.close()

    def _plot_age_group_summary(self, show_plots: bool) -> None:
        """연령대별 건강상태 비교 결과"""
        print("\n🔍 [그래프 2] 연령대별 건강상태 비교 결과")
        
        fig, ax = plt.subplots(figsize=(12, 8))
        
        age_summary = []
        age_groups = list(set(r.age_group for r in self.results))
        
        for age in sorted(age_groups):
            age_data = [r for r in self.results if r.age_group == age]
            total_diseases = len(age_data)
            significant_count = sum(1 for r in age_data if r.p_value < 0.05)
            sr_higher_count = sum(1 for r in age_data 
                                if r.p_value < 0.05 and r.rate_difference > 0)
            sr_lower_count = sum(1 for r in age_data 
                               if r.p_value < 0.05 and r.rate_difference < 0)
            
            age_summary.append({
                '연령대': age,
                '총질환수': total_diseases,
                'SR이_높은_질환': sr_higher_count,
                'SR이_낮은_질환': sr_lower_count,
                '유의하지않음': total_diseases - significant_count
            })
        
        age_df = pd.DataFrame(age_summary)
        
        # 누적 막대그래프
        x_pos = np.arange(len(age_df))
        ax.bar(x_pos, age_df['SR이_높은_질환'], label='SR직원이 높음 (유의)', 
               color='red', alpha=0.8)
        ax.bar(x_pos, age_df['SR이_낮은_질환'], bottom=age_df['SR이_높은_질환'], 
               label='SR직원이 낮음 (유의)', color='blue', alpha=0.8)
        ax.bar(x_pos, age_df['유의하지않음'], 
               bottom=age_df['SR이_높은_질환'] + age_df['SR이_낮은_질환'],
               label='유의한 차이 없음', color='gray', alpha=0.5)
        
        ax.set_xlabel('연령대', fontsize=12)
        ax.set_ylabel('질환 개수', fontsize=12)
        ax.set_title('연령대별 건강상태 비교 결과', fontsize=14, fontweight='bold')
        ax.set_xticks(x_pos)
        ax.set_xticklabels([f"{age}대" for age in age_df['연령대']])
        ax.legend()
        ax.grid(True, alpha=0.3, axis='y')
        
        plt.tight_layout()
        if show_plots:
            plt.show()
        plt.close()

    def _plot_top_higher_diseases(self, show_plots: bool) -> None:
        """SR직원이 국가평균보다 높은 질환 TOP 5"""
        print("\n🔍 [그래프 3] SR직원이 국가평균보다 높은 질환 TOP 5")
        
        higher_results = [r for r in self.results if r.rate_difference > 0]
        if not higher_results:
            print("SR직원이 국가평균보다 높은 질환이 없습니다.")
            return
            
        top_higher = sorted(higher_results, key=lambda x: x.rate_difference, reverse=True)[:5]
        
        fig, ax = plt.subplots(figsize=(12, 6))
        
        y_pos = range(len(top_higher))
        rates = [r.rate_difference for r in top_higher]
        labels = [f"{r.age_group}대-{r.disease}" for r in top_higher]
        
        ax.barh(y_pos, rates, color='red', alpha=0.7)
        ax.set_yticks(y_pos)
        ax.set_yticklabels(labels)
        ax.set_xlabel('비율 차이 (SR - 국가평균)', fontsize=12)
        ax.set_title('SR직원이 국가평균보다 높은 질환 TOP 5', fontsize=14, fontweight='bold')
        ax.grid(True, alpha=0.3, axis='x')
        
        # 값 표시
        for i, rate in enumerate(rates):
            ax.text(rate + 0.001, i, f"{rate:.3f}", va='center', fontsize=10)
        
        plt.tight_layout()
        if show_plots:
            plt.show()
        plt.close()

    def _plot_top_lower_diseases(self, show_plots: bool) -> None:
        """SR직원이 국가평균보다 낮은 질환 TOP 5"""
        print("\n🔍 [그래프 4] SR직원이 국가평균보다 낮은 질환 TOP 5")
        
        lower_results = [r for r in self.results if r.rate_difference < 0]
        if not lower_results:
            print("SR직원이 국가평균보다 낮은 질환이 없습니다.")
            return
            
        top_lower = sorted(lower_results, key=lambda x: x.rate_difference)[:5]
        
        fig, ax = plt.subplots(figsize=(12, 6))
        
        y_pos = range(len(top_lower))
        rates = [r.rate_difference for r in top_lower]
        labels = [f"{r.age_group}대-{r.disease}" for r in top_lower]
        
        ax.barh(y_pos, rates, color='blue', alpha=0.7)
        ax.set_yticks(y_pos)
        ax.set_yticklabels(labels)
        ax.set_xlabel('비율 차이 (SR - 국가평균)', fontsize=12)
        ax.set_title('SR직원이 국가평균보다 낮은 질환 TOP 5', fontsize=14, fontweight='bold')
        ax.grid(True, alpha=0.3, axis='x')
        
        # 값 표시
        for i, rate in enumerate(rates):
            ax.text(rate - 0.001, i, f"{rate:.3f}", va='center', ha='right', fontsize=10)
        
        plt.tight_layout()
        if show_plots:
            plt.show()
        plt.close()

    def _plot_significance_distribution(self, show_plots: bool) -> None:
        """전체 결과의 통계적 유의성 분포"""
        print("\n🔍 [그래프 5] 전체 결과의 통계적 유의성 분포")
        
        fig, ax = plt.subplots(figsize=(10, 8))
        
        corrected_alpha = 0.05 / len(self.results)
        bonferroni_significant = sum(1 for r in self.results if r.p_value < corrected_alpha)
        general_significant = sum(1 for r in self.results if r.p_value < 0.05) - bonferroni_significant
        not_significant = len(self.results) - sum(1 for r in self.results if r.p_value < 0.05)
        
        significance_counts = {
            '본페로니 유의': bonferroni_significant,
            '일반 유의': general_significant,
            '유의하지 않음': not_significant
        }
        
        colors = ['darkred', 'orange', 'lightgray']
        explode = (0.1, 0.05, 0)
        
        wedges, texts, autotexts = ax.pie(significance_counts.values(), 
                                         labels=significance_counts.keys(),
                                         colors=colors, explode=explode,
                                         autopct='%1.1f%%', startangle=90)
        
        ax.set_title('전체 비교 결과의 통계적 유의성 분포', fontsize=14, fontweight='bold')
        
        # 범례에 개수 추가
        legend_labels = [f'{key}: {value}건' for key, value in significance_counts.items()]
        ax.legend(wedges, legend_labels, loc="center left", bbox_to_anchor=(1, 0, 0.5, 1))
        
        plt.tight_layout()
        if show_plots:
            plt.show()
        plt.close()

    def _plot_significant_details(self, show_plots: bool) -> None:
        """통계적으로 유의한 결과 상세 비교"""
        significant_results = [r for r in self.results if r.p_value < 0.05]
        
        if not significant_results:
            print("\n📊 통계적으로 유의한 차이를 보이는 질환이 없어 상세 비교 그래프를 생략합니다.")
            return
            
        print("\n🔍 [그래프 6] 통계적으로 유의한 차이를 보이는 질환별 상세 비교")
        
        fig, ax = plt.subplots(figsize=(16, 8))
        
        x_pos = np.arange(len(significant_results))
        sr_rates = [r.sr_rate for r in significant_results]
        national_rates = [r.national_rate for r in significant_results]
        
        width = 0.35
        bars1 = ax.bar(x_pos - width/2, sr_rates, width, label='SR직원', 
                       color='red', alpha=0.8)
        bars2 = ax.bar(x_pos + width/2, national_rates, width, label='국가평균', 
                       color='blue', alpha=0.8)
        
        ax.set_xlabel('연령대 - 질환', fontsize=12)
        ax.set_ylabel('의심환자 비율', fontsize=12)
        ax.set_title('통계적으로 유의한 차이를 보이는 질환별 상세 비교', 
                     fontsize=14, fontweight='bold')
        ax.set_xticks(x_pos)
        ax.set_xticklabels([f"{r.age_group}대-{r.disease}" for r in significant_results], 
                          rotation=45, ha='right')
        ax.legend()
        ax.grid(True, alpha=0.3, axis='y')
        
        # 값과 p-value 표시
        for i, (bar1, bar2) in enumerate(zip(bars1, bars2)):
            height1 = bar1.get_height()
            height2 = bar2.get_height()
            result = significant_results[i]
            
            ax.text(bar1.get_x() + bar1.get_width()/2., height1 + 0.002,
                   f'{height1:.3f}', ha='center', va='bottom', 
                   fontsize=9, fontweight='bold')
            ax.text(bar2.get_x() + bar2.get_width()/2., height2 + 0.002,
                   f'{height2:.3f}', ha='center', va='bottom', 
                   fontsize=9, fontweight='bold')
            
            # p-value 표시
            max_height = max(height1, height2)
            ax.text(x_pos[i], max_height + 0.008,
                   f'p={result.p_value:.3f}', ha='center', va='bottom', 
                   fontsize=8, style='italic', color='darkgreen')
        
        plt.tight_layout()
        if show_plots:
            plt.show()
        plt.close()


def main():
    """메인 실행 함수"""
    # 데이터 파일 경로 설정
    data_path = './health/propotion_result.parquet'
    
    try:
        # 분석기 초기화 및 실행
        analyzer = HealthDataAnalyzer(data_path)
        
        # 데이터 로드
        analyzer.load_data()
        
        # 비율검정 수행
        results = analyzer.perform_proportion_tests()
        print(f"\n총 {len(results)}개의 비율검정이 완료되었습니다.")
        
        # 유의한 결과 분석
        analyzer.analyze_significant_results()
        
        # 시각화 생성
        analyzer.create_visualizations(show_plots=True)
        
        # 요약표 생성 및 출력
        disease_summary, detailed_summary = analyzer.create_summary_tables()
        
        print("\n" + "="*120)
        print("질환별 요약 결과")
        print("="*120)
        print(disease_summary.to_string(index=False))
        
        print("\n" + "="*140)
        print("상세 분석 결과")
        print("="*140)
        print(detailed_summary.to_string(index=False))
        
    except Exception as e:
        print(f"분석 중 오류가 발생했습니다: {e}")


if __name__ == '__main__':
    main()