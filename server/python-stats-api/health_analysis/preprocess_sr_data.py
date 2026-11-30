import pandas as pd
import numpy as np
from typing import Dict, List, Optional, Tuple, Union
import logging
from pathlib import Path
import warnings

# 로깅 설정
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

# 경고 무시
warnings.filterwarnings('ignore', category=FutureWarning)
warnings.filterwarnings('ignore', category=UserWarning)


class HealthDataConfig:
    """건강검진 데이터 전처리 설정 클래스"""
    
    # 표준 컬럼명 정의 (2022년 기준)
    STANDARD_COLUMNS = [
        '연령대', '소속명', '일반검진_건강구분',
        '간장질환', '고혈압', '당뇨', '비만', '이상지질혈증',
        '신장질환', '기타흉부질환', '난청', '빈혈', '기타_일반',
        '특수검진_건강구분',
        '심혈관계_특수', '신경계_특수', '위장관계_특수',
        '내분비계_특수', '호흡기계_특수'
    ]
    
    # 연도별 컬럼 매핑
    YEAR_COLUMN_MAPPING = {
        '2022년': list(range(19)),  # 0-18 (19개 컬럼)
        '2023년': list(range(13)) + [19] + list(range(20, 25)),  # 기본 13개 + 특수검진 6개
        '2024년': list(range(13)) + [19] + list(range(20, 25))   # 기본 13개 + 특수검진 6개
    }
    
    # 연령대 매핑
    AGE_MAPPING = {
        20: 20, 30: 30, 40: 40, '50대이상': 50
    }
    
    # 부서 매핑
    DEPT_MAPPING = {
        '사무직': '사무',
        '비사무직(역무)': '역무',
        '비사무직(승무)': '승무',
        '비사무직(관제)': '관제',
        '비사무직(차량)': '차량'
    }
    
    # 일반검진 건강구분 수치화 매핑
    GENERAL_HEALTH_MAPPING = {
        'A': 1,      # 정상
        'C': 2,      # 요관찰
        'C2': 2,     # 요관찰
        'D': 3,      # 요치료
        'D2': 3,     # 요치료
        'no_check': 0  # 미시행
    }
    
    # 특수검진 건강구분 수치화 매핑
    SPECIAL_HEALTH_MAPPING = {
        'A': 1,      # 정상
        'CN': 2,     # 관찰
        'C1': 2,     # 관찰
        'C2': 2,     # 관찰
        'D1': 3,     # 요치료
        'D2': 3,     # 요치료
        'DN': 3,     # 요치료
        'no_check': 0  # 미시행
    }
    
    # 질환 목록
    GENERAL_DISEASES = ['간장질환', '고혈압', '당뇨', '비만', '이상지질혈증', 
                       '신장질환', '기타흉부질환', '난청', '빈혈', '기타_일반']
    
    SPECIAL_DISEASES = ['심혈관계_특수', '신경계_특수', '위장관계_특수', 
                       '내분비계_특수', '호흡기계_특수']
    
    # 분석용 주요 질환
    MAIN_DISEASES = ['고혈압', '당뇨', '비만', '이상지질혈증']
    
    # 데이터 시작 행 (0-based index)
    DATA_START_ROW = 2

class DataValidator:
    """데이터 검증 클래스"""
    
    @staticmethod
    def validate_file_path(file_path: Union[str, Path]) -> Path:
        """파일 경로 검증"""
        path = Path(file_path)
        if not path.exists():
            raise FileNotFoundError(f"파일을 찾을 수 없습니다: {path}")
        if not path.suffix.lower() in ['.xlsx', '.xls']:
            raise ValueError(f"Excel 파일이 아닙니다: {path}")
        return path
    
    @staticmethod
    def validate_dataframe(df: pd.DataFrame, min_rows: int = 10) -> bool:
        """데이터프레임 기본 검증"""
        if df is None or df.empty:
            logger.warning("빈 데이터프레임입니다.")
            return False
        
        if len(df) < min_rows:
            logger.warning(f"데이터가 너무 적습니다. 최소 {min_rows}행 필요, 현재 {len(df)}행")
            return False
        
        return True
    
    @staticmethod
    def check_missing_columns(df: pd.DataFrame, required_columns: List[str]) -> List[str]:
        """필수 컬럼 누락 확인"""
        missing_cols = [col for col in required_columns if col not in df.columns]
        if missing_cols:
            logger.warning(f"누락된 컬럼: {missing_cols}")
        return missing_cols


class DataLoader:
    """데이터 로딩 클래스"""
    
    def __init__(self, config: HealthDataConfig):
        self.config = config
    
    def load_single_year_data(self, file_path: Path, sheet_name: str) -> Optional[pd.DataFrame]:
        """단일 연도 데이터 로딩"""
        try:
            logger.info(f"{sheet_name} 데이터 로딩 중...")
            
            # 헤더 없이 데이터 읽기
            df_raw = pd.read_excel(file_path, sheet_name=sheet_name, header=None)
            
            # 실제 데이터 추출 (헤더 제외)
            df_data = df_raw.iloc[self.config.DATA_START_ROW:].copy()
            
            # 연도별 컬럼 선택
            selected_columns = self.config.YEAR_COLUMN_MAPPING.get(
                sheet_name, 
                list(range(len(self.config.STANDARD_COLUMNS)))
            )
            
            # 컬럼 선택 및 표준화
            df_selected = df_data.iloc[:, selected_columns].copy()
            
            # 컬럼 수 부족 시 NaN으로 채우기
            while df_selected.shape[1] < len(self.config.STANDARD_COLUMNS):
                df_selected[f'temp_{df_selected.shape[1]}'] = np.nan
            
            # 표준 컬럼명 설정
            df_selected.columns = self.config.STANDARD_COLUMNS[:df_selected.shape[1]]
            
            # 연도 정보 추가
            df_selected['연도'] = sheet_name.replace('년', '')
            
            # 인덱스 재설정
            df_selected.reset_index(drop=True, inplace=True)
            
            logger.info(f"{sheet_name} 로딩 완료: {df_selected.shape}")
            return df_selected
            
        except Exception as e:
            logger.error(f"{sheet_name} 로딩 실패: {str(e)}")
            return None
    
    def load_multi_year_data(self, file_path: Union[str, Path], 
                           years: List[str] = None) -> Optional[pd.DataFrame]:
        """다년도 데이터 통합 로딩"""
        file_path = DataValidator.validate_file_path(file_path)
        
        if years is None:
            years = ['2022년', '2023년', '2024년']
        
        logger.info(f"다년도 데이터 통합 시작: {years}")
        
        combined_data = []
        
        for year in years:
            df_year = self.load_single_year_data(file_path, year)
            
            if df_year is not None and DataValidator.validate_dataframe(df_year):
                combined_data.append(df_year)
                logger.info(f"{year}: {len(df_year)}건 추가")
            else:
                logger.warning(f"{year}: 데이터 없음 또는 유효하지 않음")
        
        if not combined_data:
            logger.error("통합할 유효한 데이터가 없습니다.")
            return None
        
        # 데이터 통합
        df_combined = pd.concat(combined_data, ignore_index=True)
        
        logger.info(f"데이터 통합 완료: 총 {len(df_combined)}건")
        logger.info(f"연도별 분포:\n{df_combined['연도'].value_counts().sort_index()}")
        
        return df_combined


class DataStandardizer:
    """데이터 표준화 클래스"""
    
    def __init__(self, config: HealthDataConfig):
        self.config = config
    
    def standardize_basic_variables(self, df: pd.DataFrame) -> pd.DataFrame:
        """기본 변수 표준화"""
        df_std = df.copy()
        
        logger.info("기본 변수 표준화 중...")
        
        # 연령대 표준화
        df_std['연령대_표준'] = df_std['연령대'].map(self.config.AGE_MAPPING)
        
        # 부서 표준화
        df_std['부서_표준'] = df_std['소속명'].map(self.config.DEPT_MAPPING)
        
        # 유효하지 않은 데이터 제거
        initial_size = len(df_std)
        df_std = df_std.dropna(subset=['연령대_표준', '부서_표준'])
        final_size = len(df_std)
        
        if initial_size > final_size:
            logger.info(f"유효하지 않은 연령대/부서 데이터 제거: {initial_size - final_size}건")
        
        logger.info(f"연령대 분포: {df_std['연령대_표준'].value_counts().to_dict()}")
        logger.info(f"부서 분포: {df_std['부서_표준'].value_counts().to_dict()}")
        
        return df_std
    
    def process_health_status(self, df: pd.DataFrame) -> pd.DataFrame:
        """건강 상태 데이터 처리"""
        df_processed = df.copy()
        
        logger.info("건강 상태 데이터 처리 중...")
        
        # 미시행 판정 함수
        def is_not_conducted(value):
            return (pd.isna(value) or 
                   (isinstance(value, str) and value.strip() in ['', '-']))
        
        # 검진 시행 여부 확인
        general_not_conducted = df_processed['일반검진_건강구분'].apply(is_not_conducted)
        special_not_conducted = df_processed['특수검진_건강구분'].apply(is_not_conducted)
        
        # 한쪽만 미시행인 경우 'no_check'로 표시
        general_only_not_conducted = general_not_conducted & ~special_not_conducted
        special_only_not_conducted = special_not_conducted & ~general_not_conducted
        
        df_processed.loc[general_only_not_conducted, '일반검진_건강구분'] = 'no_check'
        df_processed.loc[special_only_not_conducted, '특수검진_건강구분'] = 'no_check'
        
        # 질환 컬럼 처리
        self._process_disease_columns(df_processed, general_not_conducted, special_not_conducted)
        
        # 양쪽 모두 미시행인 데이터 제거
        both_not_conducted = general_not_conducted & special_not_conducted
        df_processed = df_processed[~both_not_conducted]
        
        # 처리 결과 로깅
        logger.info(f"일반검진만 미시행: {general_only_not_conducted.sum()}건")
        logger.info(f"특수검진만 미시행: {special_only_not_conducted.sum()}건")
        logger.info(f"양쪽 모두 미시행 (제거): {both_not_conducted.sum()}건")
        logger.info(f"최종 데이터 크기: {df_processed.shape}")
        
        return df_processed
    
    def _process_disease_columns(self, df: pd.DataFrame, 
                               general_not_conducted: pd.Series, 
                               special_not_conducted: pd.Series) -> None:
        """질환 컬럼 처리"""
        # 일반검진 질환 컬럼 처리
        general_conducted = ~general_not_conducted
        for col in self.config.GENERAL_DISEASES:
            if col in df.columns:
                empty_mask = df[col].isna() | (df[col].astype(str).str.strip() == '')
                df.loc[general_conducted & empty_mask, col] = 'A'
        
        # 특수검진 질환 컬럼 처리
        special_conducted = ~special_not_conducted
        for col in self.config.SPECIAL_DISEASES:
            if col in df.columns:
                empty_mask = df[col].isna() | (df[col].astype(str).str.strip() == '')
                df.loc[special_conducted & empty_mask, col] = 'A'


class FeatureEngineer:
    """특성 공학 클래스"""
    
    def __init__(self, config: HealthDataConfig):
        self.config = config
    
    def create_all_features(self, df: pd.DataFrame) -> pd.DataFrame:
        """모든 파생변수 생성"""
        df_features = df.copy()
        
        logger.info("파생변수 생성 시작...")
        
        # 1. 집단 구분 변수
        df_features['집단구분'] = 'SR직원'
        
        # 2. 검진 수치화
        df_features = self._create_health_score_features(df_features)
        
        # 3. 조합 변수
        df_features = self._create_combination_features(df_features)
        
        # 4. 질환별 범주 변수
        df_features = self._create_disease_category_features(df_features)
        
        # 5. 검진 시행 여부 변수
        df_features = self._create_examination_status_features(df_features)
        
        # 6. 통계 정보 출력
        self._log_feature_statistics(df_features)
        
        logger.info(f"파생변수 생성 완료: {df_features.shape}")
        
        return df_features
    
    def _create_health_score_features(self, df: pd.DataFrame) -> pd.DataFrame:
        """검진 수치화 변수 생성"""
        logger.info("검진 수치화 변수 생성 중...")
        
        # 일반검진 수치화
        df['일반검진_수치'] = df['일반검진_건강구분'].map(
            self.config.GENERAL_HEALTH_MAPPING
        ).fillna(0)
        
        # 특수검진 수치화
        df['특수검진_수치'] = df['특수검진_건강구분'].map(
            self.config.SPECIAL_HEALTH_MAPPING
        ).fillna(0)
        
        logger.info(f"일반검진 수치 분포: {df['일반검진_수치'].value_counts().to_dict()}")
        logger.info(f"특수검진 수치 분포: {df['특수검진_수치'].value_counts().to_dict()}")
        
        return df
    
    def _create_combination_features(self, df: pd.DataFrame) -> pd.DataFrame:
        """조합 변수 생성"""
        logger.info("조합 변수 생성 중...")
        
        # 연령대-부서 조합
        df['연령대_부서_조합'] = (df['연령대_표준'].astype(str) + '_' + 
                               df['부서_표준'])
        
        combination_counts = df['연령대_부서_조합'].value_counts()
        logger.info(f"연령대-부서 조합 수: {len(combination_counts)}개")
        logger.info(f"주요 조합: {combination_counts.head(5).to_dict()}")
        
        return df
    
    def _create_disease_category_features(self, df: pd.DataFrame) -> pd.DataFrame:
        """질환별 범주 변수 생성"""
        logger.info("질환별 범주 변수 생성 중...")
        
        # 범주화 함수들
        def categorize_3level(code):
            if pd.isna(code) or code == 'U':
                return None
            elif code in ['A', 'A(B)']:
                return '정상'
            elif code in ['C', 'C1', 'C2', 'CN']:
                return '질환의심'
            elif code in ['D1', 'D2', 'DN']:
                return '질환'
            else:
                return None
        
        def categorize_numeric(code):
            if pd.isna(code) or code == 'U':
                return np.nan
            elif code in ['A', 'A(B)']:
                return 1
            elif code in ['C', 'C1', 'C2', 'CN']:
                return 2
            elif code in ['D1', 'D2', 'DN']:
                return 3
            elif code == 'no_check':
                return 0
            else:
                return 0
        
        def is_normal(value):
            if pd.isna(value):
                return None
            if isinstance(value, str):
                value = value.strip()
                if value == 'A' or value.startswith('A('):
                    return True
                elif value == 'no_check':
                    return None
                else:
                    return False
            return None
        
        # 모든 질환에 대해 변수 생성
        all_diseases = self.config.GENERAL_DISEASES + self.config.SPECIAL_DISEASES
        
        for disease in all_diseases:
            if disease in df.columns:
                # 3단계 범주 변수
                df[f'{disease}_범주'] = df[disease].apply(categorize_3level)
                
                # 수치 변수
                df[f'{disease}_수치'] = df[disease].apply(categorize_numeric)
                
                # 이진 변수
                df[f'{disease}_이진'] = df[disease].apply(
                    lambda x: 0 if is_normal(x) is True else (
                        1 if is_normal(x) is False else np.nan
                    )
                )
        
        return df
    
    def _create_examination_status_features(self, df: pd.DataFrame) -> pd.DataFrame:
        """검진 시행 여부 변수 생성"""
        logger.info("검진 시행 여부 변수 생성 중...")
        
        # 검진 시행 여부
        df['일반검진_시행'] = (df['일반검진_건강구분'] != 'no_check').astype(int)
        df['특수검진_시행'] = (df['특수검진_건강구분'] != 'no_check').astype(int)
        df['양쪽검진_시행'] = ((df['일반검진_건강구분'] != 'no_check') & 
                             (df['특수검진_건강구분'] != 'no_check')).astype(int)
        
        # 시행률 계산
        total_count = len(df)
        general_rate = df['일반검진_시행'].sum() / total_count * 100
        special_rate = df['특수검진_시행'].sum() / total_count * 100
        both_rate = df['양쪽검진_시행'].sum() / total_count * 100
        
        logger.info(f"일반검진 시행률: {general_rate:.1f}%")
        logger.info(f"특수검진 시행률: {special_rate:.1f}%")
        logger.info(f"양쪽검진 시행률: {both_rate:.1f}%")
        
        return df
    
    def _log_feature_statistics(self, df: pd.DataFrame) -> None:
        """특성 통계 로깅"""
        logger.info("생성된 변수 통계:")
        
        # 주요 질환별 의심률 계산
        general_conducted = df[df['일반검진_시행'] == 1]
        
        if len(general_conducted) > 0:
            for disease in self.config.MAIN_DISEASES:
                category_col = f'{disease}_범주'
                if category_col in general_conducted.columns:
                    category_counts = general_conducted[category_col].value_counts()
                    total_count = general_conducted[category_col].count()
                    
                    if total_count > 0:
                        suspect_count = category_counts.get('질환의심', 0)
                        disease_count = category_counts.get('질환', 0)
                        suspect_rate = (suspect_count + disease_count) / total_count * 100
                        
                        logger.info(f"{disease} 의심률: {suspect_rate:.1f}%")


class AnalysisDatasetPreparer:
    """분석별 데이터셋 준비 클래스"""
    
    def __init__(self, config: HealthDataConfig):
        self.config = config
    
    def prepare_all_analysis_datasets(self, df: pd.DataFrame) -> Dict[str, Union[pd.DataFrame, Dict]]:
        """모든 분석별 데이터셋 준비"""
        logger.info("분석별 데이터셋 준비 시작")
        
        datasets = {}
        
        # 1. 카이제곱 검정용 데이터셋
        datasets.update(self._prepare_chi_square_datasets(df))
        
        # 2. 이원분산분석용 데이터셋
        datasets.update(self._prepare_anova_datasets(df))
        
        # 3. 비율 검정용 데이터셋
        datasets.update(self._prepare_proportion_datasets(df))
        
        # 4. 연도별 추이 분석용 데이터셋
        datasets.update(self._prepare_trend_datasets(df))
        
        # 5. 분석 현황 요약
        self._log_analysis_summary(df)
        
        logger.info(f"데이터셋 준비 완료: {len(datasets)}개 데이터셋")
        
        return datasets
    
    def _prepare_chi_square_datasets(self, df: pd.DataFrame) -> Dict[str, pd.DataFrame]:
        """카이제곱 검정용 데이터셋 준비"""
        logger.info("카이제곱 검정용 데이터셋 준비 중...")
        
        datasets = {}
        
        # 연령대별 건강상태 차이 분석용 (일반검진 + 특수검진 포함)
        chi_square_age_data = df[(df['일반검진_시행'] == 1) | (df['특수검진_시행'] == 1)].copy()
        chi_square_age_data = chi_square_age_data.astype({
            '연령대': 'str'
        })
        datasets['chi_square_age'] = chi_square_age_data
        
        logger.info(f"연령대별 분석 데이터: {len(chi_square_age_data)}건")
        logger.info(f"  - 일반검진 시행: {(chi_square_age_data['일반검진_시행'] == 1).sum()}건")
        logger.info(f"  - 특수검진 시행: {(chi_square_age_data['특수검진_시행'] == 1).sum()}건")
        logger.info(f"  - 양쪽검진 시행: {(chi_square_age_data['양쪽검진_시행'] == 1).sum()}건")
        
        # 부서별 건강상태 차이 분석용 (일반검진 + 특수검진 포함)
        chi_square_dept_data = df[(df['일반검진_시행'] == 1) | (df['특수검진_시행'] == 1)].copy()
        chi_square_dept_data = chi_square_dept_data.astype({
            '연령대': 'str'
        })
        datasets['chi_square_dept'] = chi_square_dept_data
        
        logger.info(f"부서별 분석 데이터: {len(chi_square_dept_data)}건")
        logger.info(f"  - 일반검진 시행: {(chi_square_dept_data['일반검진_시행'] == 1).sum()}건")
        logger.info(f"  - 특수검진 시행: {(chi_square_dept_data['특수검진_시행'] == 1).sum()}건")
        logger.info(f"  - 양쪽검진 시행: {(chi_square_dept_data['양쪽검진_시행'] == 1).sum()}건")
        
        # 일반검진 전용 카이제곱 검정 데이터셋
        chi_square_general_only = df[df['일반검진_시행'] == 1].copy()
        datasets['chi_square_general'] = chi_square_general_only
        logger.info(f"일반검진 전용 데이터: {len(chi_square_general_only)}건")
        
        # 특수검진 전용 카이제곱 검정 데이터셋
        chi_square_special_only = df[df['특수검진_시행'] == 1].copy()
        datasets['chi_square_special'] = chi_square_special_only
        logger.info(f"특수검진 전용 데이터: {len(chi_square_special_only)}건")
        
        return datasets
    
    def _prepare_anova_datasets(self, df: pd.DataFrame) -> Dict[str, pd.DataFrame]:
        """이원분산분석용 데이터셋 준비"""
        logger.info("이원분산분석용 데이터셋 준비 중...")
        
        datasets = {}
        
        # 양쪽 검진 모두 시행된 데이터만 사용
        anova_data = df[df['양쪽검진_시행'] == 1].copy()
        
        # NaN 값 확인 및 로깅
        logger.info(f"NaN 제거 전: {len(anova_data)}건")
        
        general_nan = anova_data['일반검진_수치'].isna().sum()
        special_nan = anova_data['특수검진_수치'].isna().sum()
        logger.info(f"일반검진_수치 NaN: {general_nan}개")
        logger.info(f"특수검진_수치 NaN: {special_nan}개")
        
        # NaN 값 제거
        anova_data = anova_data.dropna(
            subset=['일반검진_수치', '특수검진_수치', '연령대_표준', '부서_표준']
        )
        logger.info(f"NaN 제거 후: {len(anova_data)}건")
        
        # 샘플 크기가 작은 조합 제거 (최소 5개 이상)
        combination_counts = anova_data['연령대_부서_조합'].value_counts()
        valid_combinations = combination_counts[combination_counts >= 5].index
        anova_data = anova_data[anova_data['연령대_부서_조합'].isin(valid_combinations)]
        anova_data = anova_data.astype({
            '연령대': 'str'
        })
        
        datasets['anova'] = anova_data
        
        logger.info(f"이원분산분석 데이터: {len(anova_data)}건")
        logger.info(f"유효한 연령대-부서 조합: {len(valid_combinations)}개")
        
        # 최종 검증
        final_general_nan = anova_data['일반검진_수치'].isna().sum()
        final_special_nan = anova_data['특수검진_수치'].isna().sum()
        logger.info(f"최종 일반검진_수치 NaN: {final_general_nan}개")
        logger.info(f"최종 특수검진_수치 NaN: {final_special_nan}개")
        
        # 수치화 변수 분포 확인
        general_dist = anova_data['일반검진_수치'].value_counts().sort_index().to_dict()
        special_dist = anova_data['특수검진_수치'].value_counts().sort_index().to_dict()
        logger.info(f"일반검진_수치 분포: {general_dist}")
        logger.info(f"특수검진_수치 분포: {special_dist}")
        
        return datasets
    
    def _prepare_proportion_datasets(self, df: pd.DataFrame) -> Dict[str, Union[pd.DataFrame, Dict]]:
        """비율 검정용 데이터셋 준비"""
        logger.info("비율 검정용 데이터셋 준비 중...")
        
        datasets = {}
        
        # SR 직원 데이터 (일반검진 시행자 기준)
        proportion_data = df[df['일반검진_시행'] == 1].copy()
        datasets['proportion'] = proportion_data
        
        # 연령대별/질환별 의심환자 비율 요약 테이블 생성
        proportion_summary = {}
        target_diseases = ['간장질환', '고혈압', '당뇨', '신장질환', '기타흉부질환', 
                          '이상지질혈증', '빈혈', '기타_일반']
        
        for disease in target_diseases:
            binary_col = f'{disease}_이진'
            category_col = f'{disease}_범주'
            
            if binary_col in proportion_data.columns:
                # 이진 변수 기준 요약
                age_disease_summary = proportion_data.groupby('연령대_표준')[binary_col].agg([
                    'count', 'sum', 'mean'
                ]).round(4)
                age_disease_summary.columns = ['총인원', '의심자수', '의심률']
                proportion_summary[f'{disease}_이진'] = age_disease_summary
            
            if category_col in proportion_data.columns:
                # 3단계 범주 기준 요약
                category_summary = proportion_data.groupby(['연령대_표준', category_col]).size().unstack(fill_value=0)
                proportion_summary[f'{disease}_범주'] = category_summary
        
        datasets['proportion_summary'] = proportion_summary
        logger.info(f"비율 검정 데이터: {len(proportion_data)}건")
        
        return datasets
    
    def _prepare_trend_datasets(self, df: pd.DataFrame) -> Dict[str, Union[pd.DataFrame, Dict]]:
        """연도별 추이 분석용 데이터셋 준비"""
        logger.info("연도별 추이 분석용 데이터셋 준비 중...")
        
        datasets = {}
        
        # 일반검진 시행자 기준 추이 분석
        trend_general = df[df['일반검진_시행'] == 1].copy()
        datasets['trend_general'] = trend_general
        
        # 특수검진 시행자 기준 추이 분석
        trend_special = df[df['특수검진_시행'] == 1].copy()
        datasets['trend_special'] = trend_special
        
        # 통합 추이 분석 (어느 검진이라도 시행)
        trend_combined = df[(df['일반검진_시행'] == 1) | (df['특수검진_시행'] == 1)].copy()
        datasets['trend'] = trend_combined
        
        # 연도별 질환 의심률 요약 (일반검진 기준)
        yearly_trends_general = {}
        target_diseases = ['간장질환', '고혈압', '당뇨', '신장질환', '기타흉부질환', 
                          '이상지질혈증', '빈혈', '기타_일반']
        
        for disease in target_diseases:
            binary_col = f'{disease}_이진'
            category_col = f'{disease}_범주'
            
            if binary_col in trend_general.columns:
                year_disease_summary = trend_general.groupby('연도')[binary_col].agg([
                    'count', 'sum', 'mean'
                ]).round(4)
                year_disease_summary.columns = ['총인원', '의심자수', '의심률']
                yearly_trends_general[f'{disease}_이진'] = year_disease_summary
            
            if category_col in trend_general.columns:
                category_trend = trend_general.groupby(['연도', category_col]).size().unstack(fill_value=0)
                yearly_trends_general[f'{disease}_범주'] = category_trend
        
        datasets['yearly_trends'] = yearly_trends_general
        
        logger.info(f"일반검진 추이 데이터: {len(trend_general)}건")
        logger.info(f"특수검진 추이 데이터: {len(trend_special)}건")
        logger.info(f"통합 추이 데이터: {len(trend_combined)}건")
        
        return datasets
    
    def _log_analysis_summary(self, df: pd.DataFrame) -> None:
        """검진별 분석 현황 요약 로깅"""
        logger.info("검진별 분석 현황 요약")
        
        logger.info("📊 일반검진 질환 분석 가능:")
        for disease in self.config.GENERAL_DISEASES:
            if f'{disease}_범주' in df.columns:
                conducted_data = df[df['일반검진_시행'] == 1]  
                total = conducted_data[f'{disease}_범주'].count()
                logger.info(f"  • {disease}: {total}명 분석 가능")
        
        logger.info("🔬 특수검진 질환 분석 가능:")
        for disease in self.config.SPECIAL_DISEASES:
            if f'{disease}_범주' in df.columns:
                conducted_data = df[df['특수검진_시행'] == 1]
                total = conducted_data[f'{disease}_범주'].count()
                logger.info(f"  • {disease}: {total}명 분석 가능")


class HealthDataPreprocessor:
    """건강검진 데이터 전처리 메인 클래스"""
    
    def __init__(self, config: HealthDataConfig = None):
        self.config = config or HealthDataConfig()
        self.data_loader = DataLoader(self.config)
        self.data_standardizer = DataStandardizer(self.config)
        self.feature_engineer = FeatureEngineer(self.config)
        self.dataset_preparer = AnalysisDatasetPreparer(self.config)
    
    def preprocess(self, file_path: Union[str, Path], 
                   years: List[str] = None) -> Optional[pd.DataFrame]:
        """전체 전처리 파이프라인 실행"""
        logger.info("건강검진 데이터 전처리 시작")
        
        try:
            # 1. 데이터 로딩
            df_combined = self.data_loader.load_multi_year_data(file_path, years)
            if df_combined is None:
                return None
            
            # 2. 기본 변수 표준화
            df_standardized = self.data_standardizer.standardize_basic_variables(df_combined)
            
            # 3. 건강 상태 처리
            df_processed = self.data_standardizer.process_health_status(df_standardized)
            
            # 4. 파생변수 생성
            df_final = self.feature_engineer.create_all_features(df_processed)
            
            logger.info(f"전처리 완료: 최종 데이터 크기 {df_final.shape}")
            
            return df_final
            
        except Exception as e:
            logger.error(f"전처리 중 오류 발생: {str(e)}")
            return None
    
    def prepare_analysis_datasets(self, df: pd.DataFrame) -> Dict[str, Union[pd.DataFrame, Dict]]:
        """분석별 데이터셋 준비"""
        return self.dataset_preparer.prepare_all_analysis_datasets(df)
    
    def get_analysis_ready_data(self, df: pd.DataFrame, 
                              analysis_type: str = 'chi_square') -> pd.DataFrame:
        """분석 타입별 데이터 준비 (하위 호환성을 위해 유지)"""
        if analysis_type == 'chi_square':
            return self._prepare_chi_square_data(df)
        elif analysis_type == 'anova':
            return self._prepare_anova_data(df)
        elif analysis_type == 'proportion':
            return self._prepare_proportion_data(df)
        else:
            logger.warning(f"알 수 없는 분석 타입: {analysis_type}")
            return df
    
    def _prepare_chi_square_data(self, df: pd.DataFrame) -> pd.DataFrame:
        """카이제곱 검정용 데이터 준비 (하위 호환성)"""
        logger.info("카이제곱 검정용 데이터 준비 중...")
        
        # 범주형 변수만 필요
        category_columns = [col for col in df.columns if col.endswith('_범주')]
        base_columns = ['연령대_표준', '부서_표준', '연도', '집단구분']
        
        selected_columns = base_columns + category_columns
        available_columns = [col for col in selected_columns if col in df.columns]
        
        return df[available_columns].copy()
    
    def _prepare_anova_data(self, df: pd.DataFrame) -> pd.DataFrame:
        """분산분석용 데이터 준비 (하위 호환성)"""
        logger.info("분산분석용 데이터 준비 중...")
        
        # 수치형 변수 필요
        numeric_columns = [col for col in df.columns if col.endswith('_수치')]
        base_columns = ['연령대_표준', '부서_표준', '연령대_부서_조합', '연도']
        
        selected_columns = base_columns + numeric_columns
        available_columns = [col for col in selected_columns if col in df.columns]
        
        return df[available_columns].copy()
    
    def _prepare_proportion_data(self, df: pd.DataFrame) -> pd.DataFrame:
        """비율검정용 데이터 준비 (하위 호환성)"""
        logger.info("비율검정용 데이터 준비 중...")
        
        # 이진 변수와 기본 정보 필요
        binary_columns = [col for col in df.columns if col.endswith('_이진')]
        base_columns = ['연령대_표준', '부서_표준', '연도', '집단구분']
        status_columns = ['일반검진_시행', '특수검진_시행']
        
        selected_columns = base_columns + binary_columns + status_columns
        available_columns = [col for col in selected_columns if col in df.columns]
        
        return df[available_columns].copy()


def main():
    """메인 함수 - 사용 예시"""
    # 설정
    config = HealthDataConfig()
    preprocessor = HealthDataPreprocessor(config)
    
    # 파일 경로 (실제 경로로 수정 필요)
    file_path = './health/빅데이터_자료(건강검진 결과).xlsx'
    
    try:
        # 전처리 실행
        df_processed = preprocessor.preprocess(file_path)
        
        if df_processed is not None:
            logger.info("\n=== 전처리 결과 요약 ===")
            logger.info(f"최종 데이터 크기: {df_processed.shape}")
            logger.info(f"컬럼 수: {len(df_processed.columns)}")
            logger.info(f"연도별 분포:\n{df_processed['연도'].value_counts()}")
            logger.info(f"연령대별 분포:\n{df_processed['연령대_표준'].value_counts()}")
            logger.info(f"부서별 분포:\n{df_processed['부서_표준'].value_counts()}")
            
            # 분석별 데이터셋 준비
            logger.info("\n=== 분석별 데이터셋 준비 ===")
            analysis_datasets = preprocessor.prepare_analysis_datasets(df_processed)
            
            logger.info(f"준비된 데이터셋 수: {len(analysis_datasets)}")
            
            # 각 데이터셋 정보 출력
            for dataset_name, dataset in analysis_datasets.items():
                if isinstance(dataset, pd.DataFrame):
                    logger.info(f"  - {dataset_name}: {dataset.shape}")
                elif isinstance(dataset, dict):
                    logger.info(f"  - {dataset_name}: {len(dataset)}개 요약 테이블")
            
            # 기존 방식 호환성 확인 (선택사항)
            logger.info("\n=== 기존 방식 호환성 확인 ===")
            chi_square_data = preprocessor.get_analysis_ready_data(df_processed, 'chi_square')
            anova_data = preprocessor.get_analysis_ready_data(df_processed, 'anova')
            proportion_data = preprocessor.get_analysis_ready_data(df_processed, 'proportion')
            
            logger.info(f"카이제곱 검정용 데이터: {chi_square_data.shape}")
            logger.info(f"분산분석용 데이터: {anova_data.shape}")
            logger.info(f"비율검정용 데이터: {proportion_data.shape}")
            
            # 실제 분석에서 사용할 주요 데이터셋들
            logger.info("\n=== 주요 분석 데이터셋 ===")
            logger.info(f"1. 연령대별 카이제곱 검정: {analysis_datasets['chi_square_age'].shape}")
            logger.info(f"2. 부서별 카이제곱 검정: {analysis_datasets['chi_square_dept'].shape}")
            logger.info(f"3. 이원분산분석: {analysis_datasets['anova'].shape}")
            logger.info(f"4. 비율 검정: {analysis_datasets['proportion'].shape}")
            logger.info(f"5. 연도별 추이 분석: {analysis_datasets['trend'].shape}")

            # 분석데이터셋 저장
            analysis_datasets['chi_square_age'].to_parquet('./health/chi_square_age.parquet')
            analysis_datasets['chi_square_dept'].to_parquet('./health/chi_square_dept.parquet')
            analysis_datasets['anova'].to_parquet('./health/anova_dataset.parquet')
            analysis_datasets['proportion'].to_csv('./health/proportion_dataset.csv', index=False)

            return analysis_datasets

        else:
            logger.info("전처리 실패")
            return None
            
    except Exception as e:
        logger.error(f"메인 실행 중 오류: {str(e)}")
        return None


if __name__ == '__main__':
    main()