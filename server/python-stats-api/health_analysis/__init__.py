"""
건강검진 통계 분석 모듈

이 패키지는 SR 직원 및 국가 건강검진 데이터의 전처리 및 통계 분석을 제공합니다.

모듈 구성:
- preprocess_sr_data: SR 직원 건강검진 데이터 전처리
- preprocess_national_data: 국가 건강검진 데이터 전처리
- chi_square_analysis: 카이제곱 검정 분석
- anova_analysis: ANOVA 이원분산분석
- proportion_test: 비율검정 분석
"""

from .preprocess_sr_data import (
    HealthDataConfig,
    DataValidator,
    DataLoader,
    DataStandardizer,
    FeatureEngineer
)

from .preprocess_national_data import (
    DataPaths,
    HealthDataProcessor
)

from .chi_square_analysis import (
    HealthItemConfig,
    ChiSquareResult,
    ChiSquareAnalyzer,
    StatisticalCorrection,
    ResultVisualizer
)

from .anova_analysis import (
    ANOVAResult,
    TukeyResult,
    HealthDataConfig as ANOVAHealthDataConfig,
    HealthANOVAAnalyzer
)

from .proportion_test import (
    ProportionTestResult,
    StatisticalAnalyzer,
    HealthDataAnalyzer
)

__all__ = [
    # SR 데이터 전처리
    'HealthDataConfig',
    'DataValidator',
    'DataLoader',
    'DataStandardizer',
    'FeatureEngineer',
    
    # 국가 데이터 전처리
    'DataPaths',
    'HealthDataProcessor',
    
    # 카이제곱 검정
    'HealthItemConfig',
    'ChiSquareResult',
    'ChiSquareAnalyzer',
    'StatisticalCorrection',
    'ResultVisualizer',
    
    # ANOVA 분석
    'ANOVAResult',
    'TukeyResult',
    'ANOVAHealthDataConfig',
    'HealthANOVAAnalyzer',
    
    # 비율검정
    'ProportionTestResult',
    'StatisticalAnalyzer',
    'HealthDataAnalyzer',
]

__version__ = '1.0.0'
