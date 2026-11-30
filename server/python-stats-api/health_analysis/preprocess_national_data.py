import pandas as pd
import numpy as np
from pathlib import Path
from typing import Dict, List, Tuple, Optional
import logging
from dataclasses import dataclass

# 로깅 설정
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

@dataclass
class DataPaths:
    """데이터 파일 경로 관리 클래스"""
    health_2011_2017: str = './health/nature/연령별_성별_일반건강검진_대상_및_수검인원_현황__전체_2011_2017.csv'
    health_2018_2022: str = './health/nature/연령별_성별_일반건강검진_대상_및_수검인원_현황__전체_2018_2022.csv'
    disease_suspicion_2011_2022: str = './health/nature/연령별_성별_일반건강검진_판정결과_질환의심_세부현황_2011_2022.csv'
    sr_proportion_dataset: str = './health/proportion_dataset.csv'

class HealthDataProcessor:
    """건강검진 데이터 전처리 클래스"""
    
    def __init__(self, data_paths: DataPaths):
        self.paths = data_paths
        self.disease_mapping = {
            '간장질환_이진': '간장질환',
            '고혈압_이진': '고혈압',
            '당뇨_이진': '당뇨병',
            '이상지질혈증_이진': '이상지질혈증',
            '신장질환_이진': '신장질환',
            '기타흉부질환_이진': '기타흉부질환',
            '빈혈_이진': '빈혈증'
        }
        
        self.age_mapping = {
            20: '20대',
            30: '30대',
            40: '40대',
            50: '50대'
        }
        
        self.disease_order = [
            "일반질환_실인원", "폐결핵", "기타흉부질환", "이상지질혈증", "간장질환", 
            "신장질환", "빈혈증", "골다공증", "기타질환", 
            "고혈압_당뇨병_실인원", "고혈압", "당뇨병"
        ]

    def load_data(self, file_path: str, encoding: str = 'utf-8') -> pd.DataFrame:
        """데이터 파일 로드"""
        try:
            return pd.read_csv(file_path, encoding=encoding)
        except FileNotFoundError:
            logger.error(f"파일을 찾을 수 없습니다: {file_path}")
            raise
        except Exception as e:
            logger.error(f"파일 로드 중 오류 발생: {e}")
            raise

    def preprocess_2011_2017_data(self, df: pd.DataFrame) -> pd.DataFrame:
        """2011-2017 데이터 전처리"""
        # 헤더 행 제거 (실제 데이터는 3번째 행부터)
        df_clean = df.iloc[2:].copy()
        
        # 1차검진 수검인원 컬럼만 선택
        years = ['2011', '2012', '2013', '2014', '2015', '2016', '2017']
        checkup_cols = []
        
        for i, year in enumerate(years):
            col_idx = 2 + (i * 4) + 1  # 수검인원 컬럼 인덱스
            if col_idx < len(df_clean.columns):
                checkup_cols.append(df_clean.columns[col_idx])
        
        # 필요한 컬럼 선택 및 컬럼명 변경
        selected_cols = ['연령별(1)', '성별(1)'] + checkup_cols
        df_processed = df_clean[selected_cols].copy()
        df_processed.columns = ['연령대', '성별'] + years
        
        return df_processed

    def preprocess_2018_2022_data(self, df: pd.DataFrame) -> pd.DataFrame:
        """2018-2022 데이터 전처리"""
        # 헤더 행 제거
        df_clean = df.iloc[1:].copy()
        
        # 수검인원 컬럼 선택
        years = ['2018', '2019', '2020', '2021', '2022']
        checkup_cols = []
        
        for i, year in enumerate(years):
            col_idx = 2 + (i * 2) + 1  # 수검인원 컬럼
            if col_idx < len(df_clean.columns):
                checkup_cols.append(df_clean.columns[col_idx])
        
        # 필요한 컬럼 선택 및 컬럼명 변경
        selected_cols = ['연령별(1)', '성별(1)'] + checkup_cols
        df_processed = df_clean[selected_cols].copy()
        df_processed.columns = ['연령대', '성별'] + years
        
        return df_processed

    def filter_age_groups(self, df: pd.DataFrame) -> pd.DataFrame:
        """연령대 필터링 (20-60세)"""
        age_patterns = ['20 ~', '25 ~', '30 ~', '35 ~', '40 ~', '45 ~', '50 ~', '55 ~']
        age_mask = df['연령대'].str.contains('|'.join(age_patterns), na=False)
        return df[age_mask].copy()

    def convert_to_numeric(self, df: pd.DataFrame, year_columns: List[str]) -> pd.DataFrame:
        """수치형 데이터로 변환"""
        for col in year_columns:
            df[col] = pd.to_numeric(df[col], errors='coerce').fillna(0)
        return df

    def group_age_data(self, df: pd.DataFrame, year_columns: List[str]) -> pd.DataFrame:
        """연령대별 그룹핑"""
        age_mapping = {
            '20 ~ 24세': '20대', '25 ~ 29세': '20대',
            '30 ~ 34세': '30대', '35 ~ 39세': '30대',
            '40 ~ 44세': '40대', '45 ~ 49세': '40대',
            '50 ~ 54세': '50대', '55 ~ 59세': '50대'
        }
        
        df['연령대_그룹'] = df['연령대'].map(age_mapping)
        df = df.dropna(subset=['연령대_그룹'])
        
        # 그룹별 집계
        df_grouped = df.groupby(['연령대_그룹'])[year_columns].sum().reset_index()
        
        return df_grouped

    def preprocess_national_health_checkup_data(self) -> Tuple[pd.DataFrame, Dict[str, int]]:
        """국가 건강검진 데이터 전처리"""
        logger.info("국가 건강검진 데이터 전처리 시작")
        
        # 데이터 로드
        df_2011_2017 = self.load_data(self.paths.health_2011_2017)
        df_2018_2022 = self.load_data(self.paths.health_2018_2022)
        
        # 데이터 전처리
        df_2011_2017_processed = self.preprocess_2011_2017_data(df_2011_2017)
        df_2018_2022_processed = self.preprocess_2018_2022_data(df_2018_2022)
        
        # 데이터 병합
        df_merged = pd.merge(df_2011_2017_processed, df_2018_2022_processed, 
                           on=['연령대', '성별'], how='inner')
        
        # 성별이 '합계'인 행만 필터링
        df_merged = df_merged[df_merged['성별'] == '합계'].copy()
        df_merged = df_merged.drop('성별', axis=1)
        
        # 연령대 필터링
        df_merged = self.filter_age_groups(df_merged)
        
        # 수치형 변환
        year_columns = [str(year) for year in range(2011, 2023)]
        df_merged = self.convert_to_numeric(df_merged, year_columns)
        
        # 연도별 전체 수검인원 합계 계산
        total_by_year = {year: int(df_merged[year].sum()) for year in year_columns}
        
        self._print_yearly_summary(total_by_year, df_merged)
        
        return df_merged, total_by_year

    def prepare_analysis_data(self, df_merged: pd.DataFrame) -> pd.DataFrame:
        """가설 4 분석을 위한 데이터 준비"""
        logger.info("분석용 데이터 준비 시작")
        
        year_columns = [str(year) for year in range(2011, 2023)]
        df_grouped = self.group_age_data(df_merged, year_columns)
        
        logger.info("연령대 그룹별 2022년 수검인원:")
        for _, row in df_grouped.iterrows():
            logger.info(f"{row['연령대_그룹']}: {int(row['2022']):,}명")
        
        total_2022 = df_grouped['2022'].sum()
        logger.info(f"전체 (20-50대): {int(total_2022):,}명")
        
        return df_grouped

    def prepare_disease_data(self) -> pd.DataFrame:
        """질환의심 데이터 준비"""
        logger.info("질환의심 데이터 준비 시작")
        
        df_disease = self.load_data(self.paths.disease_suspicion_2011_2022)
        
        # 불필요한 행 제거
        df_disease = df_disease.drop(list(range(0, 8)))  # 총합, 10대 데이터 삭제
        df_disease = df_disease.drop(list(range(32, 50)))  # 65세 이상 데이터 삭제
        
        # 연령대 변환
        df_disease['연령별(1)'] = df_disease['연령별(1)'].apply(
            lambda x: 50 if int(x[0]) >= 5 else int(x[0]) * 10
        )
        
        # 결측치 처리
        df_disease = df_disease.replace('-', 0)
        
        # 데이터 타입 변환
        type_dict = {col: 'int' for col in df_disease.columns if col != '성별(1)'}
        df_disease = df_disease.astype(type_dict)
        
        # 성별이 '합계'인 행만 필터링
        df_disease = df_disease[df_disease['성별(1)'] == '합계']
        df_disease = df_disease.drop(columns=['성별(1)'])
        
        return df_disease

    def fix_column_names_and_process_data(self, df: pd.DataFrame) -> Optional[pd.DataFrame]:
        """컬럼명 수정 및 데이터 정리"""
        logger.info("컬럼명 수정 및 데이터 정리 시작")
        
        # 새로운 컬럼명 생성
        new_columns = ['연령대']
        
        # 연도별 질환 컬럼명 생성 (2011~2022)
        for year in range(2011, 2023):
            for disease in self.disease_order:
                new_columns.append(f"{year}_{disease}")
        
        logger.info(f"기존 컬럼 수: {len(df.columns)}, 예상 컬럼 수: {len(new_columns)}")
        
        # 컬럼 수 검증 및 처리
        if len(df.columns) == len(new_columns) + 1:
            df_fixed = df.iloc[:, 1:].copy()
            df_fixed.columns = new_columns
            logger.info("첫 번째 컬럼 제거 후 컬럼명 수정 완료")
        elif len(df.columns) == len(new_columns):
            df_fixed = df.copy()
            df_fixed.columns = new_columns
            logger.info("기존 컬럼 구조 유지하며 컬럼명 수정 완료")
        else:
            logger.error(f"컬럼 수가 맞지 않습니다. 기존: {len(df.columns)}, 예상: {len(new_columns)}")
            return None
        
        logger.info(f"수정된 데이터 형태: {df_fixed.shape}")
        logger.info(f"연령대 목록: {df_fixed['연령대'].unique().tolist()}")
        
        return df_fixed

    def filter_and_group_data(self, df_fixed: pd.DataFrame, analysis_data: pd.DataFrame) -> Optional[pd.DataFrame]:
        """데이터 필터링 및 그룹핑"""
        if df_fixed is None:
            return None
        
        logger.info("데이터 필터링 및 그룹핑 시작")
        
        # 연령대 그룹 매핑
        df_fixed['연령대_그룹'] = df_fixed['연령대'].map(self.age_mapping)
        
        # 실인원 컬럼 제외하고 질환별 컬럼만 추출
        target_diseases = ["폐결핵", "기타흉부질환", "이상지질혈증", "간장질환", 
                          "신장질환", "빈혈증", "골다공증", "기타질환", "고혈압", "당뇨병"]
        
        # 데이터 변환 (wide to long format)
        processed_data = []
        
        for _, row in df_fixed.iterrows():
            age_group = row['연령대_그룹']
            
            for year in range(2011, 2023):
                for disease in target_diseases:
                    col_name = f"{year}_{disease}"
                    if col_name in df_fixed.columns:
                        value = self._clean_value(row[col_name])
                        
                        processed_data.append({
                            '연령대': age_group,
                            '연도': year,
                            '질환': disease,
                            '의심인원': value,
                        })
        
        # DataFrame 생성 및 그룹핑
        df_processed = pd.DataFrame(processed_data)
        df_grouped = df_processed.groupby(['연령대', '연도', '질환'])['의심인원'].sum().reset_index()
        
        # 수검인원 정보 추가
        result_data = []
        for _, row in df_grouped.iterrows():
            age = row['연령대']
            year = row['연도']
            
            # 해당 연령대와 연도의 수검인원 찾기
            matching_rows = analysis_data[analysis_data['연령대_그룹'] == age]
            if not matching_rows.empty:
                people = int(matching_rows.iloc[0][str(year)])
            else:
                people = 0
            
            result_data.append({
                '연령대': age,
                '연도': year,
                '질환': row['질환'],
                '수검인원': people,
                '의심인원': row['의심인원'],
                '의심비율': row['의심인원'] / people if people > 0 else 0,
                '집단': '국가평균'
            })
        
        result_df = pd.DataFrame(result_data)
        logger.info(f"최종 그룹핑된 데이터 형태: {result_df.shape}")
        
        return result_df

    def load_sr_data(self) -> pd.DataFrame:
        """SR 직원 데이터 로드 및 전처리"""
        logger.info("SR 직원 데이터 로드 시작")
        
        df_sr = self.load_data(self.paths.sr_proportion_dataset)
        
        logger.info(f"SR 데이터 형태: {df_sr.shape}")
        logger.info(f"연도 범위: {df_sr['연도'].min()} ~ {df_sr['연도'].max()}")
        
        # 연령대 매핑
        df_sr['연령대'] = df_sr['연령대_표준'].apply(lambda x: f'{x}대')
        
        # SR 데이터를 long format으로 변환
        sr_long_data = []
        
        for year in sorted(df_sr['연도'].unique()):
            year_data = df_sr[df_sr['연도'] == year]
            
            for age in ['20대', '30대', '40대', '50대']:
                age_data = year_data[year_data['연령대'] == age]
                
                if len(age_data) == 0:
                    continue
                
                total_people = len(age_data)
                
                for sr_col, disease_name in self.disease_mapping.items():
                    if sr_col in age_data.columns:
                        suspect_count = age_data[sr_col].sum()
                        suspect_rate = suspect_count / total_people if total_people > 0 else 0
                        
                        sr_long_data.append({
                            '연령대': age,
                            '연도': year,
                            '질환': disease_name,
                            '수검인원': total_people,
                            '의심인원': suspect_count,
                            '의심비율': suspect_rate,
                            '집단': 'SR직원'
                        })
        
        df_sr_processed = pd.DataFrame(sr_long_data)
        logger.info(f"SR 데이터 변환 완료: {df_sr_processed.shape}")
        
        return df_sr_processed

    def integrate_data(self, df_national: pd.DataFrame, df_sr: pd.DataFrame) -> pd.DataFrame:
        """국가 데이터와 SR 데이터 통합"""
        logger.info("데이터 통합 시작")
        
        common_columns = ['연령대', '연도', '질환', '수검인원', '의심인원', '의심비율', '집단']
        df_national_common = df_national[common_columns].copy()
        df_sr_common = df_sr[common_columns].copy()
        
        df_integrated = pd.concat([df_national_common, df_sr_common], ignore_index=True)
        
        # 공통 질환만 필터링
        national_diseases = set(df_national['질환'].unique())
        sr_diseases = set(df_sr['질환'].unique())
        common_diseases = national_diseases & sr_diseases
        
        result = df_integrated[df_integrated['질환'].isin(common_diseases)].copy()
        
        logger.info(f"공통 질환: {common_diseases}")
        logger.info(f"통합 데이터 형태: {result.shape}")
        
        return result

    def _clean_value(self, value) -> int:
        """값 정리 함수"""
        if pd.isna(value) or value == '-' or str(value).strip() == '':
            return 0
        try:
            return int(float(str(value).replace(',', '')))
        except:
            return 0

    def _print_yearly_summary(self, total_by_year: Dict[str, int], df_merged: pd.DataFrame):
        """연도별 요약 정보 출력"""
        logger.info("=== 국가 건강검진 1차검진 수검인원 연도별 합계 (20-60세) ===")
        for year, total in total_by_year.items():
            logger.info(f"{year}년: {total:,}명")
        
        logger.info(f"전체 기간 총합 (20-60세): {sum(total_by_year.values()):,}명")
        
        logger.info("=== 연령대별 수검인원 (2022년 기준) ===")
        for _, row in df_merged.iterrows():
            logger.info(f"{row['연령대']}: {int(row['2022']):,}명")

    def run_full_pipeline(self) -> pd.DataFrame:
        """전체 파이프라인 실행"""
        logger.info("건강검진 데이터 전처리 파이프라인 시작")
        
        try:
            # 1. 국가 건강검진 데이터 전처리
            processed_data, yearly_totals = self.preprocess_national_health_checkup_data()

            # 2. 분석용 데이터 준비
            analysis_data = self.prepare_analysis_data(processed_data)

            # 3. 질환의심 데이터 준비
            disease_data = self.prepare_disease_data()
            disease_data_fixed = self.fix_column_names_and_process_data(disease_data)

            # 4. 국가 데이터 처리
            df_national = self.filter_and_group_data(disease_data_fixed, analysis_data)

            # 5. SR 데이터 로드
            df_sr = self.load_sr_data()

            # 6. 데이터 통합
            result = self.integrate_data(df_national, df_sr)

            # 7. 데이터 저장
            result.to_parquet('./health/test/propotion_result.parquet')

            logger.info("건강검진 데이터 전처리 파이프라인 완료")
            return result

        except Exception as e:
            logger.error(f"파이프라인 실행 중 오류 발생: {e}")
            raise

def main():
    # 데이터 경로 설정
    data_paths = DataPaths()
    
    processor = HealthDataProcessor(data_paths)
    result = processor.run_full_pipeline()

    return result

if __name__ == '__main__':
    result = main()