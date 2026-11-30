import pandas as pd
import matplotlib.pyplot as plt
import numpy as np
from statsmodels.stats.anova import anova_lm
from statsmodels.formula.api import ols
from statsmodels.stats.multicomp import pairwise_tukeyhsd
import warnings
import logging
from typing import Dict, List, Optional, Tuple, Union
from dataclasses import dataclass
from pathlib import Path

warnings.filterwarnings('ignore')

# 한글 폰트 설정은 main.py에서 전역으로 처리
# plt.rcParams['axes.unicode_minus'] = False  # main.py에서 설정됨

# 로거 설정
def setup_logger(name: str = __name__, level: int = logging.INFO) -> logging.Logger:
    """로거 설정"""
    logger = logging.getLogger(name)
    
    if not logger.handlers:
        handler = logging.StreamHandler()
        formatter = logging.Formatter(
            '%(asctime)s - %(name)s - %(levelname)s - %(message)s'
        )
        handler.setFormatter(formatter)
        logger.addHandler(handler)
        logger.setLevel(level)
    
    return logger


@dataclass
class ANOVAResult:
    """ANOVA 분석 결과를 담는 데이터 클래스"""
    model: object
    anova_table: pd.DataFrame
    sample_size: int
    age_effect_p: float
    dept_effect_p: float
    interaction_p: float
    age_significant: bool
    dept_significant: bool
    interaction_significant: bool


@dataclass
class TukeyResult:
    """Tukey HSD 사후검정 결과를 담는 데이터 클래스"""
    high_risk: List[Dict]
    low_risk: List[Dict]
    overall_mean: float
    significant_pairs: pd.DataFrame


class HealthDataConfig:
    """건강검진 데이터 분석 설정 클래스"""
    
    # 검진 항목 정의
    GENERAL_DISEASES = [
        '간장질환_수치', '고혈압_수치', '당뇨_수치', '비만_수치', 
        '이상지질혈증_수치', '신장질환_수치', '기타흉부질환_수치', 
        '난청_수치', '빈혈_수치', '기타_일반_수치'
    ]
    
    SPECIAL_DISEASES = [
        '심혈관계_특수_수치', '신경계_특수_수치', '위장관계_특수_수치', 
        '내분비계_특수_수치', '호흡기계_특수_수치'
    ]
    
    # 질병명 매핑
    DISEASE_NAMES = {
        '간장질환_수치': '간장질환',
        '고혈압_수치': '고혈압',
        '당뇨_수치': '당뇨',
        '비만_수치': '비만',
        '이상지질혈증_수치': '이상지질혈증',
        '신장질환_수치': '신장질환',
        '기타흉부질환_수치': '기타흉부질환',
        '난청_수치': '난청',
        '빈혈_수치': '빈혈',
        '기타_일반_수치': '기타_일반',
        '심혈관계_특수_수치': '심혈관계',
        '신경계_특수_수치': '신경계',
        '위장관계_특수_수치': '위장관계',
        '내분비계_특수_수치': '내분비계',
        '호흡기계_특수_수치': '호흡기계'
    }
    
    @property
    def all_diseases(self) -> List[str]:
        """모든 질병 항목 반환"""
        return self.GENERAL_DISEASES + self.SPECIAL_DISEASES


class HealthANOVAAnalyzer:
    """건강검진 데이터 ANOVA 분석기"""
    
    def __init__(self, config: HealthDataConfig = None, alpha: float = 0.05, logger: logging.Logger = None):
        """
        Args:
            config: 설정 객체
            alpha: 유의수준 (기본값: 0.05)
            logger: 로거 객체
        """
        self.config = config or HealthDataConfig()
        self.alpha = alpha
        self.logger = logger or setup_logger(self.__class__.__name__)
        self.results = {}
        self.significant_interactions = []
    
    def load_data(self, file_path: Union[str, Path]) -> pd.DataFrame:
        """데이터 로드"""
        file_path = Path(file_path)
        
        if not file_path.exists():
            self.logger.error(f"데이터 파일을 찾을 수 없습니다: {file_path}")
            raise FileNotFoundError(f"데이터 파일을 찾을 수 없습니다: {file_path}")
        
        try:
            if file_path.suffix == '.parquet':
                data = pd.read_parquet(file_path)
                self.logger.info(f"Parquet 파일 로드 완료: {file_path}")
            elif file_path.suffix == '.csv':
                data = pd.read_csv(file_path)
                self.logger.info(f"CSV 파일 로드 완료: {file_path}")
            else:
                self.logger.error(f"지원하지 않는 파일 형식입니다: {file_path.suffix}")
                raise ValueError(f"지원하지 않는 파일 형식입니다: {file_path.suffix}")
            
            self.logger.info(f"데이터 로드 성공: {len(data)}행, {len(data.columns)}열")
            return data
            
        except Exception as e:
            self.logger.error(f"데이터 로드 중 오류 발생: {str(e)}")
            raise
    
    def validate_data(self, data: pd.DataFrame) -> bool:
        """데이터 유효성 검증"""
        required_columns = ['연령대', '부서_표준'] + self.config.all_diseases
        missing_columns = [col for col in required_columns if col not in data.columns]
        
        if missing_columns:
            self.logger.error(f"필수 컬럼이 누락되었습니다: {missing_columns}")
            raise ValueError(f"필수 컬럼이 누락되었습니다: {missing_columns}")
        
        self.logger.info("데이터 유효성 검증 통과")
        return True
    
    def perform_two_way_anova(self, data: pd.DataFrame, disease_col: str) -> Optional[ANOVAResult]:
        """이원분산분석 수행"""
        try:
            # 결측치 제거
            clean_data = data[['연령대', '부서_표준', disease_col]].dropna()
            
            if len(clean_data) < 10:  # 최소 샘플 수 체크
                self.logger.warning(f"{disease_col}의 샘플 수가 부족합니다 (n={len(clean_data)})")
                return None
            
            self.logger.debug(f"{disease_col}에 대한 ANOVA 분석 시작 (샘플 수: {len(clean_data)})")
            
            # OLS 모델 생성 (상호작용 포함)
            formula = f"{disease_col} ~ C(연령대) + C(부서_표준) + C(연령대):C(부서_표준)"
            model = ols(formula, data=clean_data).fit()
            
            # ANOVA 테이블 생성
            anova_table = anova_lm(model, typ=2)
            
            # 결과 객체 생성
            result = ANOVAResult(
                model=model,
                anova_table=anova_table,
                sample_size=len(clean_data),
                age_effect_p=anova_table.loc['C(연령대)', 'PR(>F)'],
                dept_effect_p=anova_table.loc['C(부서_표준)', 'PR(>F)'],
                interaction_p=anova_table.loc['C(연령대):C(부서_표준)', 'PR(>F)'],
                age_significant=anova_table.loc['C(연령대)', 'PR(>F)'] < self.alpha,
                dept_significant=anova_table.loc['C(부서_표준)', 'PR(>F)'] < self.alpha,
                interaction_significant=anova_table.loc['C(연령대):C(부서_표준)', 'PR(>F)'] < self.alpha
            )
            
            self.logger.info(f"{disease_col} ANOVA 분석 완료 - 상호작용 유의성: {result.interaction_significant}")
            return result
            
        except Exception as e:
            self.logger.error(f"{disease_col} ANOVA 분석 중 오류 발생: {str(e)}")
            return None
    
    def perform_tukey_hsd(self, data: pd.DataFrame, disease_col: str) -> Tuple[Optional[object], Optional[pd.DataFrame]]:
        """Tukey HSD 사후검정 수행"""
        try:
            clean_data = data[['연령대', '부서_표준', disease_col, '연령대_부서_조합']].dropna()
            
            if len(clean_data) < 10:
                self.logger.warning(f"{disease_col}의 Tukey HSD - 샘플 수 부족 (n={len(clean_data)})")
                return None, None
            
            self.logger.debug(f"{disease_col}에 대한 Tukey HSD 사후검정 시작")
            
            # 연령대-부서 조합에 대한 Tukey HSD
            tukey_result = pairwise_tukeyhsd(
                endog=clean_data[disease_col], 
                groups=clean_data['연령대_부서_조합'], 
                alpha=self.alpha
            )
            
            self.logger.info(f"{disease_col} Tukey HSD 사후검정 완료")
            return tukey_result, clean_data
            
        except Exception as e:
            self.logger.error(f"{disease_col} Tukey HSD 사후검정 중 오류 발생: {str(e)}")
            return None, None
    
    def analyze_tukey_results(self, tukey_result: object, clean_data: pd.DataFrame, 
                            disease_col: str) -> Optional[TukeyResult]:
        """Tukey HSD 결과 분석"""
        if tukey_result is None:
            return None
        
        try:
            self.logger.debug(f"{disease_col}의 Tukey 결과 분석 시작")
            
            # 각 그룹의 평균값 계산
            group_means = clean_data.groupby('연령대_부서_조합')[disease_col].agg(['mean', 'count']).reset_index()
            group_means = group_means[group_means['count'] >= 3]  # 최소 3명 이상
            group_means = group_means.sort_values('mean', ascending=False)
            
            # 전체 평균 계산
            overall_mean = clean_data[disease_col].mean()
            overall_std = clean_data[disease_col].std()
            
            # Tukey 결과를 DataFrame으로 변환 (간단한 방법)
            significant_pairs = self._parse_tukey_results(tukey_result)
            
            if significant_pairs is None or len(significant_pairs) == 0:
                self.logger.warning(f"{disease_col}에서 유의한 그룹 간 차이를 찾지 못했습니다")
                return None
            
            # 위험도가 높은/낮은 그룹 식별
            high_risk_groups = self._identify_risk_groups(
                group_means, overall_mean, significant_pairs, high_risk=True
            )
            
            low_risk_groups = self._identify_risk_groups(
                group_means, overall_mean, significant_pairs, high_risk=False
            )
            
            self.logger.info(f"{disease_col} Tukey 결과 분석 완료 - 고위험군: {len(high_risk_groups)}개, 저위험군: {len(low_risk_groups)}개")
            
            return TukeyResult(
                high_risk=high_risk_groups[:3],  # 상위 3개
                low_risk=low_risk_groups[:3],    # 하위 3개
                overall_mean=overall_mean,
                significant_pairs=significant_pairs
            )
            
        except Exception as e:
            self.logger.error(f"Tukey 결과 분석 중 오류 발생: {str(e)}")
            return None
    
    def _parse_tukey_results(self, tukey_result: object) -> Optional[pd.DataFrame]:
        """Tukey 결과 파싱 (간단한 버전)"""
        try:
            # summary() 결과를 파싱
            summary_str = str(tukey_result)
            lines = summary_str.split('\n')
            
            # 헤더 찾기
            header_idx = -1
            for i, line in enumerate(lines):
                if 'group1' in line and 'group2' in line:
                    header_idx = i
                    break
            
            if header_idx == -1:
                self.logger.warning("Tukey 결과에서 헤더를 찾을 수 없습니다")
                return None
            
            # 데이터 파싱
            tukey_data = []
            for line in lines[header_idx+2:]:
                if line.strip() and not line.startswith('-'):
                    parts = line.split()
                    if len(parts) >= 7:
                        tukey_data.append({
                            'group1': parts[0],
                            'group2': parts[1],
                            'meandiff': float(parts[2]),
                            'p-adj': float(parts[3]),
                            'lower': float(parts[4]),
                            'upper': float(parts[5]),
                            'reject': parts[6].lower() == 'true'
                        })
            
            if not tukey_data:
                self.logger.warning("Tukey 결과에서 데이터를 파싱할 수 없습니다")
                return None
                
            tukey_df = pd.DataFrame(tukey_data)
            significant_pairs = tukey_df[tukey_df['reject'] == True]
            self.logger.debug(f"유의한 쌍의 수: {len(significant_pairs)}")
            return significant_pairs
            
        except Exception as e:
            self.logger.error(f"Tukey 결과 파싱 중 오류 발생: {str(e)}")
            return None
    
    def _identify_risk_groups(self, group_means: pd.DataFrame, overall_mean: float, 
                            significant_pairs: pd.DataFrame, high_risk: bool = True) -> List[Dict]:
        """위험도 그룹 식별"""
        risk_groups = []
        
        # 상위/하위 그룹 선택
        if high_risk:
            target_groups = group_means.head(5)
            condition = lambda x: x > overall_mean
        else:
            target_groups = group_means.tail(5)
            condition = lambda x: x < overall_mean
        
        for _, group_info in target_groups.iterrows():
            group_name = group_info['연령대_부서_조합']
            group_mean = group_info['mean']
            
            # 이 그룹이 다른 그룹들과 유의하게 다른지 확인
            has_significant_diff = any(
                (significant_pairs['group1'] == group_name) | 
                (significant_pairs['group2'] == group_name)
            )
            
            if has_significant_diff and condition(group_mean):
                risk_groups.append({
                    'group': group_name,
                    'mean': group_mean,
                    'count': group_info['count']
                })
        
        return risk_groups
    
    def create_interaction_plot(self, data: pd.DataFrame, disease_col: str, 
                              title: str, plot_type: str = 'simple') -> Optional[plt.Figure]:
        """상호작용 차트 생성"""
        try:
            clean_data = data[['연령대', '부서_표준', disease_col]].dropna()
            
            if len(clean_data) < 10:
                self.logger.warning(f"{disease_col} 차트 생성 - 데이터 부족 (n={len(clean_data)})")
                return None
            
            self.logger.debug(f"{disease_col}에 대한 {plot_type} 차트 생성 시작")
            
            if plot_type == 'simple':
                fig = self._create_simple_chart(clean_data, disease_col, title)
            elif plot_type == 'story':
                fig = self._create_story_chart(clean_data, disease_col, title)
            else:
                self.logger.error(f"지원하지 않는 차트 타입: {plot_type}")
                raise ValueError(f"지원하지 않는 차트 타입: {plot_type}")
            
            if fig:
                self.logger.info(f"{disease_col} {plot_type} 차트 생성 완료")
            else:
                self.logger.warning(f"{disease_col} {plot_type} 차트 생성 실패")
                
            return fig
                
        except Exception as e:
            self.logger.error(f"차트 생성 중 오류 발생: {str(e)}")
            return None
    
    def _create_simple_chart(self, clean_data: pd.DataFrame, disease_col: str, title: str) -> plt.Figure:
        """간단한 위험도 순위 차트"""
        # 연령대별 부서별 평균 계산
        summary_stats = clean_data.groupby(['연령대', '부서_표준'])[disease_col].agg(['mean', 'count']).reset_index()
        summary_stats = summary_stats[summary_stats['count'] >= 3]
        
        if len(summary_stats) < 5:
            return None
        
        # 전체 평균 계산
        overall_mean = clean_data[disease_col].mean()
        
        # 위험도 구분
        summary_stats['위험도구분'] = summary_stats['mean'].apply(
            lambda x: '🔴 높음' if x > overall_mean * 1.2 else 
                     '🟡 보통' if x > overall_mean * 0.8 else '🟢 낮음'
        )
        summary_stats['연령대_부서'] = summary_stats['연령대'].astype(str) + '-' + summary_stats['부서_표준']
        
        # 차트 생성
        fig, ax = plt.subplots(1, 1, figsize=(14, 8))
        fig.suptitle(f'{title} - 연령대와 부서별 건강위험도 순위', fontsize=16, fontweight='bold')
        
        # 위험도 순으로 정렬
        sorted_stats = summary_stats.sort_values('mean', ascending=True)
        
        # 색상 매핑
        colors = []
        for risk in sorted_stats['위험도구분']:
            if '🔴' in risk:
                colors.append('#FF4444')
            elif '🟡' in risk:
                colors.append('#FFAA00')
            else:
                colors.append('#44AA44')
        
        # 가로 막대 차트
        bars = ax.barh(range(len(sorted_stats)), sorted_stats['mean'], 
                      color=colors, alpha=0.8)
        ax.set_yticks(range(len(sorted_stats)))
        ax.set_yticklabels(sorted_stats['연령대_부서'], fontsize=12)
        ax.set_xlabel(f'{title} 점수', fontsize=14, fontweight='bold')
        
        # 전체 평균선 추가
        ax.axvline(overall_mean, color='black', linestyle='--', linewidth=3, 
                  alpha=0.8, label=f'전체평균 ({overall_mean:.2f})')
        ax.legend(fontsize=12)
        
        # 수치 표시
        for i, (bar, mean_val, count) in enumerate(zip(bars, sorted_stats['mean'], sorted_stats['count'])):
            ax.text(bar.get_width() + 0.02, bar.get_y() + bar.get_height()/2, 
                   f'{mean_val:.2f}\n({count}명)', ha='left', va='center', 
                   fontsize=11, fontweight='bold')
        
        ax.grid(axis='x', alpha=0.3)
        ax.set_xlim(0, sorted_stats['mean'].max() * 1.3)
        plt.tight_layout()
        
        return fig
    
    def _create_story_chart(self, clean_data: pd.DataFrame, disease_col: str, title: str) -> plt.Figure:
        """스토리텔링 방식의 차트"""
        # 조합별 통계
        clean_data['연령대_부서_조합'] = clean_data['연령대'].astype(str) + '-' + clean_data['부서_표준']
        combo_stats = clean_data.groupby('연령대_부서_조합')[disease_col].agg(['mean', 'count', 'std']).reset_index()
        combo_stats = combo_stats[combo_stats['count'] >= 3]
        
        if len(combo_stats) < 5:
            return None
        
        # 전체 평균과 표준편차
        overall_mean = clean_data[disease_col].mean()
        overall_std = clean_data[disease_col].std()
        
        # 위험도 분류
        combo_stats['위험도'] = combo_stats['mean'].apply(
            lambda x: '위험' if x > overall_mean + 0.5 * overall_std else
                     '주의' if x > overall_mean else '양호'
        )
        
        # 차트 생성
        fig, axes = plt.subplots(2, 1, figsize=(14, 12))
        fig.suptitle(f'{title} 위험군 집중 분석', fontsize=18, fontweight='bold')
        
        # 1. 위험군 발견 - 상위 8개
        ax1 = axes[0]
        top_8 = combo_stats.nlargest(8, 'mean')
        
        colors = ['#FF4444' if x == '위험' else '#FFAA00' if x == '주의' else '#44AA44' 
                 for x in top_8['위험도']]
        
        bars1 = ax1.bar(range(len(top_8)), top_8['mean'], 
                       color=colors, alpha=0.8, width=0.6)
        ax1.set_xticks(range(len(top_8)))
        ax1.set_xticklabels(top_8['연령대_부서_조합'], rotation=45, ha='right', fontsize=12)
        ax1.set_ylabel(f'{title} 점수', fontweight='bold', fontsize=14)
        
        # 평균선들
        ax1.axhline(overall_mean, color='blue', linestyle='--', linewidth=3, 
                   alpha=0.8, label=f'전체평균 ({overall_mean:.2f})')
        
        risk_threshold = overall_mean + 0.5 * overall_std
        ax1.axhline(risk_threshold, color='red', linestyle=':', linewidth=2, 
                   alpha=0.7, label=f'위험기준 ({risk_threshold:.2f})')
        
        ax1.legend(fontsize=12)
        
        # 수치 표시
        for bar, mean_val, count in zip(bars1, top_8['mean'], top_8['count']):
            height = bar.get_height()
            ax1.text(bar.get_x() + bar.get_width()/2, height + 0.02, 
                    f'{mean_val:.2f}\n({count}명)', ha='center', va='bottom', 
                    fontsize=11, fontweight='bold')
        
        ax1.grid(axis='y', alpha=0.3)
        ax1.set_ylim(0, top_8['mean'].max() * 1.2)
        
        # 2. 통계 요약 텍스트
        ax2 = axes[1]
        ax2.axis('off')
        
        # 통계 계산
        위험군_수 = len(combo_stats[combo_stats['위험도'] == '위험'])
        주의군_수 = len(combo_stats[combo_stats['위험도'] == '주의'])
        양호군_수 = len(combo_stats[combo_stats['위험도'] == '양호'])
        
        최고위험_그룹 = combo_stats.loc[combo_stats['mean'].idxmax(), '연령대_부서_조합']
        최고위험_점수 = combo_stats['mean'].max()
        최저위험_그룹 = combo_stats.loc[combo_stats['mean'].idxmin(), '연령대_부서_조합']
        최저위험_점수 = combo_stats['mean'].min()
        
        # 요약 텍스트 생성
        summary_text = f"""
🚨 {title} 위험군 집중 분석 결과

📊 위험도 분포:
🔴 위험군: {위험군_수}개 그룹 ({위험군_수/len(combo_stats)*100:.1f}%)
🟡 주의군: {주의군_수}개 그룹 ({주의군_수/len(combo_stats)*100:.1f}%)
🟢 양호군: {양호군_수}개 그룹 ({양호군_수/len(combo_stats)*100:.1f}%)

📈 핵심 지표:
• 최고 위험 그룹: {최고위험_그룹} ({최고위험_점수:.2f}점)
• 최저 위험 그룹: {최저위험_그룹} ({최저위험_점수:.2f}점)
• 위험도 격차: {최고위험_점수 - 최저위험_점수:.2f}점
• 전체 평균: {overall_mean:.2f}점

💡 관리 방안:
• 🔴 위험군: 즉시 집중 관리 프로그램 실시
• 🟡 주의군: 정기 모니터링 및 예방 교육 강화
• 🟢 양호군: 현재 관리 방법 유지
        """
        
        ax2.text(0.05, 0.95, summary_text.strip(), transform=ax2.transAxes, 
                fontsize=12, verticalalignment='top',
                bbox=dict(boxstyle="round,pad=0.7", facecolor="#fff5f5", 
                         alpha=0.9, edgecolor='red'))
        
        plt.tight_layout()
        return fig
    
    def analyze_all_diseases(self, data: pd.DataFrame) -> Dict:
        """모든 질병에 대한 분석 수행"""
        self.validate_data(data)
        
        # 연령대_부서_조합 컬럼 생성
        if '연령대_부서_조합' not in data.columns:
            data['연령대_부서_조합'] = data['연령대'].astype(str) + '-' + data['부서_표준']
            self.logger.debug("연령대_부서_조합 컬럼 생성 완료")
        
        results_table = []
        analyzed_count = 0
        
        self.logger.info(f"총 {len(self.config.all_diseases)}개 질병에 대한 ANOVA 분석 시작")
        
        for disease in self.config.all_diseases:
            if disease not in data.columns:
                self.logger.warning(f"컬럼 누락으로 분석 건너뜀: {disease}")
                continue
            
            result = self.perform_two_way_anova(data, disease)
            analyzed_count += 1
            
            if result:
                self.results[disease] = result
                
                # 유의성 판단
                age_sig = "유의함" if result.age_significant else "유의하지 않음"
                dept_sig = "유의함" if result.dept_significant else "유의하지 않음"
                interaction_sig = "유의함" if result.interaction_significant else "유의하지 않음"
                
                if result.interaction_significant:
                    self.significant_interactions.append(disease)
                
                # 결과 테이블에 추가
                results_table.append({
                    '검진 항목': self.config.DISEASE_NAMES[disease],
                    '연령대 주효과': f"p={result.age_effect_p:.4f} ({age_sig})",
                    '소속부서 주효과': f"p={result.dept_effect_p:.4f} ({dept_sig})",
                    '상호작용 효과': f"p={result.interaction_p:.4f} ({interaction_sig})",
                    '유의성': interaction_sig,
                    '해석': "연령대와 부서의 상호작용 효과 존재" if result.interaction_significant else "독립적 효과"
                })
        
        self.logger.info(f"ANOVA 분석 완료 - 분석된 질병: {analyzed_count}개, "
                        f"상호작용 유의: {len(self.significant_interactions)}개")
        
        return {
            'results_table': results_table,
            'significant_interactions': self.significant_interactions,
            'anova_results': self.results
        }
    
    def print_summary(self, analysis_results: Dict):
        """분석 결과 요약 출력"""
        results_table = analysis_results['results_table']
        
        self.logger.info("ANOVA 분석 결과 요약 출력 시작")
        
        print("\n" + "="*100)
        print("ANOVA 분석 결과 요약")
        print("="*100)
        
        # 테이블 헤더 출력
        header = f"{'#':>3} | {'검진 항목':<12} | {'연령대 주효과':<17} | {'소속부서 주효과':<17} | {'상호작용 효과':<17} | {'유의성':<10} | {'해석':<32}"
        print(header)
        print("-" * len(header))
        
        # 테이블 데이터 출력
        for i, row in enumerate(results_table, 1):
            print(f"{i:>3} | {row['검진 항목']:<12} | {row['연령대 주효과']:<17} | {row['소속부서 주효과']:<17} | {row['상호작용 효과']:<17} | {row['유의성']:<10} | {row['해석']:<32}")
        
        print("\n" + "="*100)
        summary_stats = {
            'total': len(results_table),
            'age_significant': sum(1 for r in self.results.values() if r.age_significant),
            'dept_significant': sum(1 for r in self.results.values() if r.dept_significant),
            'interaction_significant': len(self.significant_interactions)
        }
        
        print(f"총 분석 질환: {summary_stats['total']}개")
        print(f"연령대 주효과 유의: {summary_stats['age_significant']}개")
        print(f"부서 주효과 유의: {summary_stats['dept_significant']}개")
        print(f"상호작용 효과 유의: {summary_stats['interaction_significant']}개")
        
        if self.significant_interactions:
            print(f"\n상호작용 효과가 유의한 질환:")
            for i, disease in enumerate(self.significant_interactions, 1):
                p_val = self.results[disease].interaction_p
                disease_name = self.config.DISEASE_NAMES[disease]
                print(f"  {i}. {disease_name} (p = {p_val:.4f})")
                
        self.logger.info("분석 결과 요약 출력 완료")


def main():
    """메인 실행 함수"""
    # 설정 및 분석기 초기화
    config = HealthDataConfig()
    analyzer = HealthANOVAAnalyzer(config)
    
    # 데이터 로드
    try:
        df = analyzer.load_data('./health/anova_dataset.parquet')
        print(f"데이터 로드 완료: {len(df)}개 행, {len(df.columns)}개 열")
    except FileNotFoundError:
        print("데이터 파일을 찾을 수 없습니다. 경로를 확인해주세요.")
        return
    
    # 전체 분석 수행
    analysis_results = analyzer.analyze_all_diseases(df)
    
    # 결과 출력
    analyzer.print_summary(analysis_results)
    
    # 상호작용이 유의한 질병에 대한 상세 분석
    for disease in analyzer.significant_interactions:
        print(f"\n{'='*60}")
        print(f"{config.DISEASE_NAMES[disease]} - 상세 분석")
        print('='*60)
        
        # ANOVA 테이블 출력
        print("ANOVA Table:")
        print(analyzer.results[disease].anova_table)
        
        # Tukey HSD 사후검정
        tukey_result, clean_data = analyzer.perform_tukey_hsd(df, disease)
        if tukey_result and clean_data is not None:
            print(f"\n[Tukey's HSD 사후검정 결과]")
            
            # 결과 분석
            analysis_result = analyzer.analyze_tukey_results(tukey_result, clean_data, disease)
            
            if analysis_result:
                print(f"유의한 그룹 간 차이 (연령대-부서 조합)")
                
                # 건강위험도가 높은 그룹
                if analysis_result.high_risk:
                    print(f"\n건강위험도 점수가 유의하게 높은 조합:")
                    for group_info in analysis_result.high_risk:
                        print(f"- {group_info['group']}: 평균 위험도 {group_info['mean']:.3f}점")
                
                # 건강위험도가 낮은 그룹
                if analysis_result.low_risk:
                    print(f"\n건강위험도 점수가 유의하게 낮은 조합:")
                    for group_info in analysis_result.low_risk:
                        print(f"- {group_info['group']}: 평균 위험도 {group_info['mean']:.3f}점")
                
                print(f"\n참고: 전체 평균 위험도 = {analysis_result.overall_mean:.3f}점")
                print(f"총 {len(analysis_result.significant_pairs)}개의 그룹 간 유의한 차이 확인됨 (p < 0.05)")
        
        # 차트 생성 및 표시
        fig1 = analyzer.create_interaction_plot(df, disease, config.DISEASE_NAMES[disease], 'simple')
        if fig1:
            plt.show()
        
        fig2 = analyzer.create_interaction_plot(df, disease, config.DISEASE_NAMES[disease], 'story')
        if fig2:
            plt.show()


if __name__ == '__main__':
    main()