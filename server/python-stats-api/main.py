#!/usr/bin/env python3
"""
Python 통계 분석 API 서버
FastAPI 기반 RESTful API로 고급 통계 분석 제공
"""

from fastapi import FastAPI, HTTPException, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Dict, List, Any, Optional
import pandas as pd
import numpy as np
from sklearn.cluster import KMeans, DBSCAN
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import LinearRegression
from scipy import stats
from scipy.stats import chi2_contingency, ttest_ind, f_oneway
import warnings
import os
import psycopg2
from psycopg2.extras import RealDictCursor
import json
from pathlib import Path
import tempfile

# ========================================
# 한글 폰트 설정 (matplotlib 전역)
# ========================================
import matplotlib
matplotlib.use('Agg')  # GUI 없는 환경용
import matplotlib.pyplot as plt
import matplotlib.font_manager as fm

def setup_korean_font():
    """한글 폰트 설정 - 다양한 환경 지원"""
    # 우선순위 폰트 목록 (Docker/Linux/Windows 호환)
    korean_fonts = [
        'NanumGothic',           # Linux (fonts-nanum)
        'NanumBarunGothic',      # Linux
        'Malgun Gothic',         # Windows
        'AppleGothic',           # macOS
        'DejaVu Sans',           # 폴백 (한글 미지원)
    ]
    
    # 시스템 폰트 목록 가져오기
    available_fonts = set([f.name for f in fm.fontManager.ttflist])
    
    # 사용 가능한 한글 폰트 찾기
    selected_font = None
    for font in korean_fonts:
        if font in available_fonts:
            selected_font = font
            break
    
    if selected_font:
        plt.rcParams['font.family'] = selected_font
        print(f"[Font] 한글 폰트 설정: {selected_font}")
    else:
        # 폰트 파일 직접 검색 (Docker 환경)
        font_paths = [
            '/usr/share/fonts/truetype/nanum/NanumGothic.ttf',
            '/usr/share/fonts/nanum/NanumGothic.ttf',
            '/usr/share/fonts/truetype/nanum/NanumBarunGothic.ttf',
        ]
        for path in font_paths:
            if os.path.exists(path):
                fm.fontManager.addfont(path)
                font_prop = fm.FontProperties(fname=path)
                plt.rcParams['font.family'] = font_prop.get_name()
                print(f"[Font] 한글 폰트 파일 로드: {path}")
                selected_font = font_prop.get_name()
                break
    
    if not selected_font:
        print("[Font] ⚠️ 한글 폰트 없음 - 시각화에서 한글이 깨질 수 있음")
        print("[Font] 설치: apt-get install fonts-nanum 또는 fonts-nanum-extra")
    
    # 마이너스 기호 깨짐 방지
    plt.rcParams['axes.unicode_minus'] = False
    
    return selected_font

# 서버 시작 시 폰트 설정 실행
KOREAN_FONT = setup_korean_font()

# 건강검진 분석 모듈 import
from health_analysis import (
    ChiSquareAnalyzer,
    HealthANOVAAnalyzer,
    HealthDataAnalyzer as ProportionAnalyzer,
    HealthItemConfig,
    ANOVAHealthDataConfig,
    StatisticalCorrection,
    ResultVisualizer
)

# 고객구매패턴 분석 모듈 import
from customer_analysis import (
    CustomerDataPreprocessor,
    PatternAnalyzer,
    LeadTimeAnalyzer,
    CustomerSegmentation,
    DifferenceInDifferencesAnalyzer,
    RFMAnalyzer,
    CustomerPatternChiSquareAnalyzer,
    EXPECTED_COLUMNS
)
from customer_analysis.constants import (
    rename_columns as rename_customer_columns,
    COLUMN_NAME_MAPPING as CUSTOMER_COLUMN_MAPPING
)
from health_analysis.constants import (
    rename_columns as rename_health_columns,
    EXPECTED_COLUMNS as HEALTH_EXPECTED_COLUMNS,
    COLUMN_NAME_MAPPING as HEALTH_COLUMN_MAPPING
)

# 고급 ML/DL 알고리즘 import (선택적)
try:
    from advanced_ml import (
        XGBoostAnalyzer,
        TimeSeriesForecaster,
        AnomalyDetector,
        CNNPatternAnalyzer,
        DecisionTreeEDA,
        analyze_feature_importance
    )
    ADVANCED_ML_AVAILABLE = True
except (ImportError, ValueError) as e:
    print(f"[Warning] Advanced ML modules not available: {e}")
    XGBoostAnalyzer = None
    TimeSeriesForecaster = None
    AnomalyDetector = None
    CNNPatternAnalyzer = None
    DecisionTreeEDA = None
    analyze_feature_importance = None
    ADVANCED_ML_AVAILABLE = False

# Korean NLP import (선택적)
try:
    from korean_nlp import KoreanNLPAnalyzer
    KOREAN_NLP_AVAILABLE = True
except ImportError as e:
    print(f"[Warning] Korean NLP module not available: {e}")
    KoreanNLPAnalyzer = None
    KOREAN_NLP_AVAILABLE = False

# Survival Analysis import (선택적)
try:
    from survival_analysis import (
        SurvivalAnalyzer,
        WeibullTimeToEventModel,
        HazardFunctionCalculator
    )
    from survival_analysis.hazard_functions import CustomerTransitionAnalyzer
    SURVIVAL_ANALYSIS_AVAILABLE = True
except ImportError as e:
    print(f"[Warning] Survival Analysis module not available: {e}")
    SurvivalAnalyzer = None
    WeibullTimeToEventModel = None
    HazardFunctionCalculator = None
    CustomerTransitionAnalyzer = None
    SURVIVAL_ANALYSIS_AVAILABLE = False

warnings.filterwarnings('ignore')

# PostgreSQL 연결 설정
DATABASE_URL = os.environ.get("DATABASE_URL")
DB_POOL = None

def get_db_connection():
    """PostgreSQL 데이터베이스 연결 생성"""
    global DB_POOL
    if not DATABASE_URL:
        raise ValueError("DATABASE_URL environment variable not set")
    
    # 단순 연결 방식 (풀 없이)
    conn = psycopg2.connect(DATABASE_URL)
    return conn

def detect_dataset_type(columns: List[str]) -> str:
    """
    컬럼명을 기반으로 데이터셋 유형을 자동 감지
    임계값을 낮추고 부분 일치에 더 높은 점수를 부여하여 감지율 향상
    
    Args:
        columns: 컬럼명 리스트
        
    Returns:
        'customer' | 'health' | 'unknown'
    """
    if not columns:
        return 'unknown'
    
    # None/빈 값 필터링 및 소문자 변환
    columns_lower = [str(c).lower().strip() if c else '' for c in columns]
    columns_set = set(columns_lower)
    
    # 고객구매패턴 데이터 키워드 (정확 일치용)
    customer_keywords = {'customer_id', '고객id', '고객번호', 'departure_station', 'arrival_station', 
                        '출발역', '도착역', 'fare', '운임', 'train_class', '열차등급', 'route', '노선',
                        '성별', 'gender', '연령대', 'age_group', '요일', 'weekday'}
    
    # 건강검진 데이터 키워드 (정확 일치용)
    health_keywords = {'연령대', '소속명', '일반검진', '특수검진', '고혈압', '당뇨', '비만', 
                      '이상지질혈증', '간장질환', '건강구분', '부서', 'department', '신장질환',
                      '난청', '빈혈', '심혈관'}
    
    customer_match = len(customer_keywords.intersection(columns_set))
    health_match = len(health_keywords.intersection(columns_set))
    
    # 부분 일치 검사 (컬럼명에 키워드가 포함된 경우) - 더 높은 점수 부여
    for col in columns_lower:
        if not col:
            continue
        # 고객구매패턴 부분 일치
        for kw in ['customer', '고객', '출발', '도착', 'fare', '운임', '열차', 'train', '역']:
            if kw in col:
                customer_match += 1.0
                break  # 한 컬럼당 하나만 카운트
        # 건강검진 부분 일치
        for kw in ['검진', '질환', '혈압', '당뇨', '비만', '소속', 'health', '콜레스테롤']:
            if kw in col:
                health_match += 1.0
                break  # 한 컬럼당 하나만 카운트
    
    print(f"[detect_dataset_type] Customer match: {customer_match}, Health match: {health_match}")
    
    # 임계값을 1.0으로 낮춤 (1개 이상 일치하면 해당 타입으로 분류)
    if customer_match > health_match and customer_match >= 1.0:
        return 'customer'
    elif health_match > customer_match and health_match >= 1.0:
        return 'health'
    elif customer_match >= 1.0:
        return 'customer'  # 동점이면 고객 데이터로 분류 (더 일반적)
    else:
        return 'unknown'


# ========== 컬럼 매핑 정책 중앙화 ==========
# 개선제안서 4.2: 엔드포인트 그룹별 apply_mapping 정책을 한 곳에서 관리
# - False: 원본 컬럼명 유지 (advanced/*, survival/*)
# - True : 한글→영문 컬럼명 자동 매핑 필요 (customer/*, health_checkup/*)
ENDPOINT_MAPPING_POLICY: Dict[str, bool] = {
    'advanced': False,      # /advanced/* — 원본 컬럼명 유지
    'customer': True,       # /customer/* — 영문 컬럼명 필요
    'health_checkup': True, # /health_checkup/* — 영문 컬럼명 필요
    'survival': False,      # /survival/* — 원본 컬럼명 유지
    'nlp': False,           # /nlp/* — 텍스트 데이터, 매핑 불필요
    'external': False,      # /external/* — 외부 DB 원본 사용
}


def get_mapping_policy(endpoint_group: str) -> bool:
    """
    엔드포인트 그룹명으로 apply_mapping 정책 반환.
    ENDPOINT_MAPPING_POLICY에 없는 그룹은 False(원본 유지) 기본값 사용.
    
    Args:
        endpoint_group: 'advanced', 'customer', 'health_checkup', 'survival' 등
    Returns:
        True면 한글→영문 컬럼 자동 매핑 적용, False면 원본 유지
    """
    return ENDPOINT_MAPPING_POLICY.get(endpoint_group, False)


def fetch_dataset_from_db(dataset_id: str, apply_mapping: bool = True) -> List[Dict[str, Any]]:
    """
    데이터베이스에서 dataset_id로 데이터 조회
    자동으로 컬럼명 매핑을 적용하여 Python 분석 코드와 호환성 보장
    
    Args:
        dataset_id: 데이터셋 ID
        apply_mapping: 컬럼명 자동 매핑 적용 여부 (기본값: True)
        
    Returns:
        딕셔너리 리스트 형태의 데이터
    """
    conn = None
    try:
        conn = get_db_connection()
        cursor = conn.cursor(cursor_factory=RealDictCursor)
        
        # analysis_datasets 테이블에서 data와 columns 함께 조회
        cursor.execute(
            "SELECT data, columns, name FROM analysis_datasets WHERE id = %s",
            (dataset_id,)
        )
        
        result = cursor.fetchone()
        
        if not result:
            raise ValueError(f"Dataset with id '{dataset_id}' not found")
        
        # PostgreSQL JSONB 데이터를 파이썬 리스트로 변환
        data = result['data']
        columns = result['columns']
        dataset_name = result.get('name', '')
        
        if isinstance(data, str):
            data = json.loads(data)
        
        if not isinstance(data, list):
            raise ValueError(f"Invalid data format for dataset '{dataset_id}'")
        
        # 데이터가 배열의 배열인 경우 딕셔너리로 변환
        if data and isinstance(data[0], list) and columns:
            print(f"[fetch_dataset_from_db] Dataset {dataset_id}: converting array format to dict, {len(columns)} columns, {len(data)} rows")
            dict_data = []
            for row in data:
                if len(row) == len(columns):
                    row_dict = {columns[i]: row[i] for i in range(len(columns))}
                    dict_data.append(row_dict)
            data = dict_data
        
        # 딕셔너리 리스트인 경우 컬럼명 추출
        if data and isinstance(data[0], dict):
            if not columns:
                columns = list(data[0].keys())
        
        # 자동 컬럼명 매핑 적용
        if apply_mapping and columns:
            dataset_type = detect_dataset_type(columns)
            print(f"[fetch_dataset_from_db] Dataset '{dataset_name}' detected as type: {dataset_type}")
            
            if dataset_type == 'customer':
                data, new_columns, mapping = rename_customer_columns(data, columns)
                mapped_count = sum(1 for k, v in mapping.items() if k != v)
                if mapped_count > 0:
                    print(f"[fetch_dataset_from_db] Applied customer column mapping: {mapped_count} columns renamed")
                    print(f"[fetch_dataset_from_db] Mapping: {mapping}")
            
            elif dataset_type == 'health':
                data, new_columns, mapping = rename_health_columns(data, columns)
                mapped_count = sum(1 for k, v in mapping.items() if k != v)
                if mapped_count > 0:
                    print(f"[fetch_dataset_from_db] Applied health column mapping: {mapped_count} columns renamed")
                    print(f"[fetch_dataset_from_db] Mapping: {mapping}")
            
            else:
                print(f"[fetch_dataset_from_db] No column mapping applied (unknown dataset type)")
        
        print(f"[fetch_dataset_from_db] Dataset {dataset_id}: {len(data)} rows loaded")
        return data
        
    except psycopg2.Error as e:
        raise ValueError(f"Database error: {str(e)}")
    finally:
        if conn:
            conn.close()

app = FastAPI(
    title="Statistics Analysis API",
    description="AI 빅데이터 분석 플랫폼 통계 엔진",
    version="1.0.0"
)

# CORS 설정
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ========== 요청/응답 모델 ==========

class AnalysisRequest(BaseModel):
    """기존 분석 요청 (데이터 배열 전송 방식) - 하위 호환성 유지"""
    type: str
    data: List[Dict[str, Any]]
    params: Dict[str, Any] = {}


class DatasetAnalysisRequest(BaseModel):
    """Dataset ID 기반 분석 요청 (성능 최적화)"""
    type: str
    dataset_id: str
    params: Dict[str, Any] = {}


class ForecastAnalysisRequest(DatasetAnalysisRequest):
    data: Optional[List[Dict[str, Any]]] = None


class AnalysisResponse(BaseModel):
    success: bool
    result: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


class HealthResponse(BaseModel):
    status: str
    version: str
    available_analyses: List[str]


# ========== 건강검진 분석 모델 ==========

class ChiSquareRequest(BaseModel):
    """카이제곱 검정 요청"""
    data: List[Dict[str, Any]]
    independent_var: str = '부서_표준'
    dependent_vars: Optional[List[str]] = None
    test_name: str = '건강검진 카이제곱 검정'


class ChiSquareResponse(BaseModel):
    """카이제곱 검정 결과"""
    success: bool
    total_tests: int
    significant_count: int
    bonferroni_alpha: float = 0.05
    bonferroni_significant_count: int = 0
    test_results: List[Dict[str, Any]]
    error: Optional[str] = None


class ANOVARequest(BaseModel):
    """ANOVA 분석 요청"""
    data: List[Dict[str, Any]]
    disease_columns: Optional[List[str]] = None
    include_tukey: bool = True


class ANOVAResponse(BaseModel):
    """ANOVA 분석 결과"""
    success: bool
    total_tests: int
    significant_interactions: int
    anova_results: List[Dict[str, Any]]
    tukey_results: Optional[List[Dict[str, Any]]] = None
    error: Optional[str] = None


class ProportionTestRequest(BaseModel):
    """비율검정 요청"""
    data: List[Dict[str, Any]]
    age_groups: Optional[List[str]] = None
    diseases: Optional[List[str]] = None


class ProportionTestResponse(BaseModel):
    """비율검정 결과"""
    success: bool
    total_tests: int
    significant_count: int
    bonferroni_alpha: float
    test_results: List[Dict[str, Any]]
    error: Optional[str] = None


# ========== 고객구매패턴 분석 모델 ==========

class CustomerAnalysisRequest(BaseModel):
    """고객구매패턴 분석 요청"""
    data: Optional[List[List[Any]]] = None
    columns: Optional[List[str]] = None
    dataset_id: Optional[str] = None


class CustomerPatternsResponse(BaseModel):
    success: bool
    route_patterns: Optional[Dict[str, Any]] = None
    age_patterns: Optional[Dict[str, Any]] = None
    weekday_patterns: Optional[Dict[str, Any]] = None
    class_patterns: Optional[Dict[str, Any]] = None
    station_patterns: Optional[Dict[str, Any]] = None
    overall_summary: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


class CustomerLeadTimeResponse(BaseModel):
    success: bool
    distribution: Optional[Dict[str, Any]] = None
    peak_windows: Optional[Dict[str, Any]] = None
    by_route: Optional[Dict[str, Any]] = None
    by_age: Optional[Dict[str, Any]] = None
    anomalies: Optional[Dict[str, Any]] = None
    recommendations: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


class CustomerSegmentationRequest(BaseModel):
    """고객 세분화 분석 요청"""
    data: Optional[List[List[Any]]] = None
    columns: Optional[List[str]] = None
    dataset_id: Optional[str] = None
    method: str = "kmeans"
    n_clusters: int = 4


class CustomerSegmentationResponse(BaseModel):
    success: bool
    method: Optional[str] = None
    n_clusters: Optional[int] = None
    cluster_sizes: Optional[Dict[str, int]] = None
    cluster_profiles: Optional[Dict[str, Any]] = None
    labels: Optional[List[int]] = None
    error: Optional[str] = None


# ========== 고객구매패턴 추가 분석 모델 ==========

class DIDAnalysisRequest(BaseModel):
    """이중차분법(DID) 분석 요청"""
    data: Optional[List[Dict[str, Any]]] = None
    dataset_id: Optional[str] = None
    outcome_col: str  # 종속변수 (예: 운송수익)
    treatment_col: str  # 처치 여부 (0: 미할인, 1: 할인)
    period_col: str  # 기간 (0: 할인 전, 1: 할인 중/후)
    group_col: Optional[str] = None  # 그룹 변수 (예: 노선)
    control_vars: Optional[List[str]] = None  # 통제변수


class RFMAnalysisRequest(BaseModel):
    """RFM 분석 요청"""
    data: Optional[List[Dict[str, Any]]] = None
    dataset_id: Optional[str] = None
    customer_id_col: str  # 고객 ID 컬럼
    purchase_date_col: str  # 구매일자 컬럼
    amount_col: str  # 구매금액 컬럼
    n_clusters: int = 6  # 군집 수 (기본: 6)
    find_optimal: bool = False  # 최적 군집 수 찾기


class CustomerChiSquareRequest(BaseModel):
    """고객 패턴 카이제곱 분석 요청"""
    data: Optional[List[Dict[str, Any]]] = None
    dataset_id: Optional[str] = None
    age_col: str = 'age_group'  # 연령대 컬럼
    target_cols: Optional[List[str]] = None  # 분석 대상 컬럼


class OptimalClusterRequest(BaseModel):
    """최적 군집 수 분석 요청"""
    data: Optional[List[Dict[str, Any]]] = None
    dataset_id: Optional[str] = None
    max_clusters: int = 10
    feature_cols: Optional[List[str]] = None


class GapFillingRequest(BaseModel):
    """시계열 갭 채우기 요청"""
    data: Optional[List[Dict[str, Any]]] = None
    dataset_id: Optional[str] = None
    date_column: str
    value_column: str
    method: str = 'linear'
    freq: Optional[str] = None


# ========== 텍스트 분석 함수 ==========

import re
from collections import Counter
import math

# 한국어 + 영어 불용어 목록
KOREAN_STOPWORDS = {
    '의','가','이','은','들','는','좀','잘','걍','과','도','를','으로','자','에','와','한',
    '하다','합니다','있습니다','없습니다','됩니다','입니다','습니다','합니다','했습니다',
    '했어요','해요','해서','하여','하고','하면','하지','않아','않고','않으면','않습니다',
    '그','이','저','것','수','때','더','안','못','잘','좀','다','제','및','등','또','는',
    '에서','에게','에게서','으로부터','까지','부터','에서','의해','위해','대해','통해',
    '관련','대한','이런','그런','저런','이와','그와','저와','따라','따른','대해서',
    '있는','없는','하는','되는','된','된다','되어','되었','되었다','되었습니다',
    '하며','하거나','하든지','하여도','하더라도','하더니','하니','하고나서',
    '입니다','이다','이며','이고','이지','이나','이란','이라','이라고','이라는',
    '그리고','그러나','그런데','그래서','그러므로','따라서','즉','또한','또는',
    '때문에','인해','으로써','로써','에도','에만','만','만약','만일','비록',
    '위한','위해서','관하여','관해서','대하여','대해서','통하여','통해서',
    '것이','것을','것은','것도','것이다','것이며','것이고','것이라','것이지',
    '우리','여러','모든','각','각각','특히','주로','또는','아니면','혹은',
    '없이','있이','같이','처럼','보다','만큼','밖에','뿐','마저','조차','까지도',
    'a','an','the','and','or','but','in','on','at','to','for','of','with','by',
    'is','are','was','were','be','been','being','have','has','had','do','does','did',
    'this','that','these','those','it','its','they','their','them','we','our','us'
}

def tokenize_korean(text: str) -> List[str]:
    """한국어/영어 텍스트 토크나이저 (정규식 기반)"""
    if not isinstance(text, str):
        return []
    text = re.sub(r'[^\w가-힣\s]', ' ', text)
    tokens = text.split()
    result = []
    for token in tokens:
        token = token.strip()
        if len(token) < 2:
            continue
        if token.lower() in KOREAN_STOPWORDS:
            continue
        if re.match(r'^\d+$', token):
            continue
        result.append(token)
    return result

def analyze_text_statistics(data: List[Dict]) -> Dict[str, Any]:
    """텍스트 기초 통계"""
    texts = [str(d.get('text', '')) for d in data if d.get('text')]
    if not texts:
        return {'type': 'text_statistics', 'total_texts': 0, 'total_words': 0, 'total_sentences': 0, 'avg_words_per_text': 0}
    
    all_words = []
    total_sentences = 0
    for text in texts:
        words = tokenize_korean(text)
        all_words.extend(words)
        sentences = len([s for s in re.split(r'[.!?。\n]', text) if s.strip()])
        total_sentences += max(1, sentences)
    
    return {
        'type': 'text_statistics',
        'total_texts': len(texts),
        'total_words': len(all_words),
        'unique_words': len(set(all_words)),
        'total_sentences': total_sentences,
        'avg_words_per_text': round(len(all_words) / len(texts), 1) if texts else 0,
        'avg_sentences_per_text': round(total_sentences / len(texts), 1) if texts else 0,
    }

def analyze_text_frequency(data: List[Dict], top_n: int = 15) -> Dict[str, Any]:
    """단어 빈도 분석"""
    texts = [str(d.get('text', '')) for d in data if d.get('text')]
    if not texts:
        return {'type': 'text_frequency', 'top_words': []}
    
    all_words = []
    for text in texts:
        all_words.extend(tokenize_korean(text))
    
    counter = Counter(all_words)
    top_words = [
        {'word': word, 'count': count, 'frequency': round(count / len(all_words) * 100, 2)}
        for word, count in counter.most_common(top_n)
    ]
    
    return {
        'type': 'text_frequency',
        'total_words': len(all_words),
        'unique_words': len(counter),
        'top_words': top_words
    }

def analyze_keywords_tfidf(data: List[Dict], top_n: int = 10) -> Dict[str, Any]:
    """TF-IDF 키워드 추출 (sklearn 사용)"""
    try:
        from sklearn.feature_extraction.text import TfidfVectorizer
    except ImportError:
        return analyze_text_frequency(data, top_n)
    
    texts = [str(d.get('text', '')) for d in data if d.get('text')]
    if len(texts) < 1:
        return {'type': 'keywords_tfidf', 'keywords': []}
    
    cleaned_texts = [re.sub(r'[^\w가-힣\s]', ' ', t) for t in texts]
    
    def tokenizer(text):
        tokens = tokenize_korean(text)
        return tokens if tokens else ['empty']
    
    try:
        vectorizer = TfidfVectorizer(
            tokenizer=tokenizer,
            min_df=1,
            max_features=500,
        )
        tfidf_matrix = vectorizer.fit_transform(cleaned_texts)
        feature_names = vectorizer.get_feature_names_out()
        mean_tfidf = tfidf_matrix.mean(axis=0).A1
        top_indices = mean_tfidf.argsort()[::-1][:top_n]
        keywords = [
            {'keyword': feature_names[i], 'score': round(float(mean_tfidf[i]), 4)}
            for i in top_indices if mean_tfidf[i] > 0
        ]
        return {'type': 'keywords_tfidf', 'keywords': keywords}
    except Exception as e:
        return {'type': 'keywords_tfidf', 'keywords': [], 'error': str(e)}


# ========== NLP 자연어 분석 함수 ==========

# 한국어 긍정/부정 사전
POSITIVE_WORDS = {
    '좋다','좋아','좋은','좋습니다','훌륭','훌륭한','만족','만족스럽','감사','고맙','칭찬','친절',
    '빠르다','빠른','신속','즉시','즉각','깔끔','깨끗','청결','안전','편리','편리한',
    '해결','처리완료','완료','개선','발전','성공','원활','신속하게','잘','정상',
    '적극','열심','노력','최선','도움','도와','협조','협력','지원','응대',
    '우수','탁월','뛰어','최고','최상','양호','순조','정확','신뢰','믿음',
    '기쁘','행복','즐겁','희망','긍정','활발','활성','활기','효과','효율',
    '행복','기대','바람','원하','소망','바라','고대','잘처리','잘해주',
    '빨리','신속히','즉시','바로','당장','즉각적','쾌적','편안','안락',
}

NEGATIVE_WORDS = {
    '불만','불편','불쾌','불량','불필요','문제','문제점','결함','고장','오류','버그',
    '느리다','느린','지연','늦다','늦은','오래','지체','대기','장시간','오랫동안',
    '불친절','무례','냉담','불성실','나쁘다','나쁜','최악','형편없','엉터리','엉망',
    '위험','위험한','불안','불안전','파손','손상','훼손','파괴','깨진','망가진',
    '더럽','지저분','불결','냄새','악취','소음','시끄럽','민원','항의','항의하',
    '처리안','미처리','방치','방치되','방임','무시','무관심','뒤로','후순위',
    '답답','황당','황당하','어이없','어처구니','기막히','실망','실망스럽',
    '청구','과도한','부당','불합리','불공평','차별','억울','억울하','피해',
    '요청했','요구했','수차례','여러번','계속','반복','또','다시','재차',
    '없다','못하','안하','안됩','안됩니다','되지않','되지 않','해결안','해결이 안',
}

# 한국어 엔티티 패턴 (정규식)
ENTITY_PATTERNS = {
    'DATE': [
        r'\d{4}[년\-\.\/]\s*\d{1,2}[월\-\.\/]\s*\d{1,2}일?',
        r'\d{1,2}[월]\s*\d{1,2}[일]',
        r'오늘|어제|내일|이번주|지난주|이번달|지난달|올해|작년|내년',
    ],
    'ORGANIZATION': [
        r'[가-힣]{2,10}(?:청|부|처|원|청|공단|공사|기관|위원회|센터|사업소|사무소|연구원|연구소)',
        r'[가-힣]{2,6}(?:구청|시청|군청|도청|읍사무소|면사무소|동사무소|주민센터)',
        r'[가-힣]{2,8}(?:학교|대학|병원|경찰서|소방서|우체국|도서관)',
    ],
    'LOCATION': [
        r'[가-힣]{1,4}(?:특별시|광역시|특별자치시|도|특별자치도)',
        r'[가-힣]{1,4}(?:시|군|구)\s+[가-힣]{1,4}(?:읍|면|동|리)',
        r'[가-힣]{2,10}(?:로|길|대로|가)\s*\d+',
        r'[가-힣]{2,6}(?:동|로|구|시|군)\b',
    ],
    'NUMBER': [
        r'\d+(?:,\d{3})*(?:\.\d+)?(?:원|개|명|건|회|차|년|월|일|시간|분|km|m|kg|톤)',
    ],
    'PERSON': [
        r'[가-힣]{2,4}(?:씨|님|장|부장|과장|팀장|주임|계장|사원|대리|부서장)',
    ],
}

def _extract_ner_entities(text: str) -> List[Dict[str, str]]:
    """정규식 기반 한국어 엔티티 추출 (NLP 분석용)"""
    entities = []
    for entity_type, patterns in ENTITY_PATTERNS.items():
        for pattern in patterns:
            matches = re.findall(pattern, text)
            for m in matches:
                if isinstance(m, tuple):
                    m = ''.join(m)
                if len(m) >= 2:
                    entities.append({'text': m.strip(), 'type': entity_type})
    # 중복 제거
    seen = set()
    result = []
    for e in entities:
        key = (e['text'], e['type'])
        if key not in seen:
            seen.add(key)
            result.append(e)
    return result


def analyze_nlp_entity(data: List[Dict], top_n: int = 15) -> Dict[str, Any]:
    """TF-IDF 키워드 + 엔티티 인식 (NER) 분석"""
    texts = [str(d.get('text', '')) for d in data if d.get('text')]
    if not texts:
        return {'type': 'nlp_entity', 'keywords': [], 'entities': {}}

    # 1) TF-IDF 키워드
    tfidf_result = analyze_keywords_tfidf(data, top_n)
    keywords = tfidf_result.get('keywords', [])

    # 2) 엔티티 추출 (전체 텍스트)
    entity_counter: Dict[str, Dict[str, int]] = {}
    for text in texts:
        entities = _extract_ner_entities(text)
        for ent in entities:
            etype = ent['type']
            etext = ent['text']
            if etype not in entity_counter:
                entity_counter[etype] = {}
            entity_counter[etype][etext] = entity_counter[etype].get(etext, 0) + 1

    # 타입별 상위 N개 집계
    entity_summary: Dict[str, List[Dict]] = {}
    type_labels = {
        'DATE': '날짜/기간', 'ORGANIZATION': '기관명', 'LOCATION': '지역/위치',
        'NUMBER': '수치/단위', 'PERSON': '담당자/직위'
    }
    for etype, counter in entity_counter.items():
        top = sorted(counter.items(), key=lambda x: x[1], reverse=True)[:10]
        entity_summary[etype] = {
            'label': type_labels.get(etype, etype),
            'items': [{'text': t, 'count': c} for t, c in top]
        }

    return {
        'type': 'nlp_entity',
        'total_texts': len(texts),
        'keywords': keywords,
        'entities': entity_summary,
    }


def analyze_nlp_sentiment_keywords(data: List[Dict], top_n: int = 15) -> Dict[str, Any]:
    """긍정/부정 키워드 추출 및 감성 분석"""
    texts = [str(d.get('text', '')) for d in data if d.get('text')]
    if not texts:
        return {'type': 'nlp_sentiment_keywords', 'positive': [], 'negative': [], 'neutral': []}

    pos_counter: Counter = Counter()
    neg_counter: Counter = Counter()
    positive_count = 0
    negative_count = 0
    neutral_count = 0

    for text in texts:
        tokens = tokenize_korean(text)
        text_lower = text.lower()
        doc_pos = 0
        doc_neg = 0
        for token in tokens:
            if token in POSITIVE_WORDS:
                pos_counter[token] += 1
                doc_pos += 1
            elif token in NEGATIVE_WORDS:
                neg_counter[token] += 1
                doc_neg += 1
        # 문장 내 부정어 처리 (없다, 안, 못)
        negation_pattern = r'(?:안\s|못\s|없\s|않)'
        negation_hits = len(re.findall(negation_pattern, text_lower))
        if doc_neg + negation_hits > doc_pos:
            negative_count += 1
        elif doc_pos > 0:
            positive_count += 1
        else:
            neutral_count += 1

    total = len(texts)
    pos_ratio = round(positive_count / total * 100, 1) if total else 0
    neg_ratio = round(negative_count / total * 100, 1) if total else 0
    neu_ratio = round(neutral_count / total * 100, 1) if total else 0

    return {
        'type': 'nlp_sentiment_keywords',
        'total_texts': total,
        'sentiment_ratio': {
            'positive': pos_ratio,
            'negative': neg_ratio,
            'neutral': neu_ratio,
        },
        'positive_keywords': [
            {'keyword': w, 'count': c} for w, c in pos_counter.most_common(top_n)
        ],
        'negative_keywords': [
            {'keyword': w, 'count': c} for w, c in neg_counter.most_common(top_n)
        ],
    }


def analyze_nlp_topic(data: List[Dict], n_topics: int = 5, top_words: int = 8) -> Dict[str, Any]:
    """LDA 토픽 모델링"""
    try:
        from sklearn.feature_extraction.text import CountVectorizer
        from sklearn.decomposition import LatentDirichletAllocation
    except ImportError:
        return {'type': 'nlp_topic', 'topics': [], 'error': 'sklearn not available'}

    texts = [str(d.get('text', '')) for d in data if d.get('text')]
    if len(texts) < max(5, n_topics):
        return {'type': 'nlp_topic', 'topics': [], 'error': f'LDA requires at least {max(5, n_topics)} documents'}

    cleaned = [re.sub(r'[^\w가-힣\s]', ' ', t) for t in texts]

    def tokenizer(text):
        tokens = tokenize_korean(text)
        return tokens if tokens else ['empty']

    try:
        vectorizer = CountVectorizer(
            tokenizer=tokenizer,
            min_df=max(2, len(texts) // 50),
            max_features=1000,
        )
        doc_term_matrix = vectorizer.fit_transform(cleaned)
        feature_names = vectorizer.get_feature_names_out()

        actual_topics = min(n_topics, len(texts) - 1, len(feature_names))
        if actual_topics < 2:
            return {'type': 'nlp_topic', 'topics': [], 'error': 'Insufficient vocabulary for topic modeling'}

        lda = LatentDirichletAllocation(
            n_components=actual_topics,
            max_iter=20,
            learning_method='online',
            random_state=42,
        )
        lda.fit(doc_term_matrix)

        # 각 토픽별 대표 단어 추출
        topics = []
        topic_labels = ['주제 A', '주제 B', '주제 C', '주제 D', '주제 E',
                        '주제 F', '주제 G', '주제 H', '주제 I', '주제 J']
        doc_topics = lda.transform(doc_term_matrix)

        for idx, topic in enumerate(lda.components_):
            top_indices = topic.argsort()[::-1][:top_words]
            words = [
                {'word': feature_names[i], 'weight': round(float(topic[i] / topic.sum()), 4)}
                for i in top_indices
            ]
            # 해당 토픽이 지배적인 문서 수
            dominant_docs = int((doc_topics.argmax(axis=1) == idx).sum())
            topics.append({
                'topic_id': idx + 1,
                'label': topic_labels[idx] if idx < len(topic_labels) else f'주제 {idx+1}',
                'words': words,
                'doc_count': dominant_docs,
                'doc_ratio': round(dominant_docs / len(texts) * 100, 1),
            })

        # 문서 비중 기준 내림차순 정렬
        topics.sort(key=lambda x: x['doc_count'], reverse=True)

        return {
            'type': 'nlp_topic',
            'total_texts': len(texts),
            'n_topics': actual_topics,
            'topics': topics,
        }
    except Exception as e:
        return {'type': 'nlp_topic', 'topics': [], 'error': str(e)}


def analyze_nlp_association(data: List[Dict], target_words: List[str] = None,
                            top_n: int = 10, window_size: int = 5) -> Dict[str, Any]:
    """공기어(Co-occurrence) 기반 연관어 분석"""
    texts = [str(d.get('text', '')) for d in data if d.get('text')]
    if not texts:
        return {'type': 'nlp_association', 'associations': {}}

    # 전체 토큰화
    tokenized = [tokenize_korean(t) for t in texts]

    # 전체 단어 빈도 (연관어 대상 선정)
    all_words: List[str] = []
    for tokens in tokenized:
        all_words.extend(tokens)
    word_freq = Counter(all_words)

    # 대상 단어가 없으면 상위 빈도 단어 자동 선택
    if not target_words:
        target_words = [w for w, _ in word_freq.most_common(10)]

    # 슬라이딩 윈도우로 공기 빈도 계산
    co_occur: Dict[str, Counter] = {w: Counter() for w in target_words}
    for tokens in tokenized:
        for i, token in enumerate(tokens):
            if token in co_occur:
                start = max(0, i - window_size)
                end = min(len(tokens), i + window_size + 1)
                for j in range(start, end):
                    if i != j and tokens[j] not in KOREAN_STOPWORDS and len(tokens[j]) >= 2:
                        co_occur[token][tokens[j]] += 1

    # 결과 정리
    associations: Dict[str, List] = {}
    for word in target_words:
        if not co_occur[word]:
            continue
        top = co_occur[word].most_common(top_n)
        # PMI (Pointwise Mutual Information) 근사 계산
        word_count = word_freq.get(word, 1)
        total = len(all_words)
        items = []
        for assoc_word, co_count in top:
            assoc_count = word_freq.get(assoc_word, 1)
            pmi = math.log2((co_count * total) / (word_count * assoc_count + 1e-9) + 1e-9)
            items.append({
                'word': assoc_word,
                'co_count': co_count,
                'pmi': round(pmi, 3),
            })
        items.sort(key=lambda x: x['co_count'], reverse=True)
        associations[word] = items

    return {
        'type': 'nlp_association',
        'total_texts': len(texts),
        'window_size': window_size,
        'associations': associations,
    }


def analyze_nlp_trend(data: List[Dict], date_col: str = None,
                      period: str = 'month', top_n: int = 10) -> Dict[str, Any]:
    """키워드 트렌드 분석 (날짜 컬럼 있으면 시계열, 없으면 구간 분할)"""
    texts_with_meta = []
    for d in data:
        text = str(d.get('text', ''))
        date_val = d.get('date') or d.get(date_col) if date_col else None
        if text:
            texts_with_meta.append({'text': text, 'date': date_val})

    if not texts_with_meta:
        return {'type': 'nlp_trend', 'trend_data': [], 'keywords': []}

    # 전체 텍스트에서 상위 키워드 결정
    all_tokens: List[str] = []
    for item in texts_with_meta:
        all_tokens.extend(tokenize_korean(item['text']))
    global_freq = Counter(all_tokens)
    top_keywords = [w for w, _ in global_freq.most_common(top_n)]

    has_date = any(item['date'] for item in texts_with_meta)

    if has_date:
        # 날짜 파싱 및 기간별 집계
        import datetime
        dated_items = []
        for item in texts_with_meta:
            dv = item['date']
            parsed = None
            if dv:
                for fmt in ('%Y-%m-%d', '%Y/%m/%d', '%Y.%m.%d', '%Y-%m-%dT%H:%M:%S',
                            '%Y%m%d', '%Y년 %m월 %d일', '%m/%d/%Y'):
                    try:
                        parsed = datetime.datetime.strptime(str(dv)[:19], fmt)
                        break
                    except ValueError:
                        continue
            if parsed:
                dated_items.append({'tokens': tokenize_korean(item['text']), 'date': parsed})

        if dated_items:
            # 기간 키 생성
            def period_key(dt):
                if period == 'year':
                    return dt.strftime('%Y')
                elif period == 'quarter':
                    q = (dt.month - 1) // 3 + 1
                    return f"{dt.year}-Q{q}"
                elif period == 'week':
                    return dt.strftime('%Y-W%W')
                else:  # month (default)
                    return dt.strftime('%Y-%m')

            period_data: Dict[str, Counter] = {}
            for item in dated_items:
                pk = period_key(item['date'])
                if pk not in period_data:
                    period_data[pk] = Counter()
                for token in item['tokens']:
                    if token in top_keywords:
                        period_data[pk][token] += 1

            sorted_periods = sorted(period_data.keys())
            trend_data = []
            for pk in sorted_periods:
                entry: Dict[str, Any] = {'period': pk}
                for kw in top_keywords:
                    entry[kw] = period_data[pk].get(kw, 0)
                trend_data.append(entry)

            return {
                'type': 'nlp_trend',
                'mode': 'time_series',
                'period': period,
                'total_texts': len(texts_with_meta),
                'keywords': top_keywords,
                'trend_data': trend_data,
            }

    # 날짜 없음: 텍스트를 N개 구간으로 분할하여 키워드 변화 추적
    n_segments = min(10, max(3, len(texts_with_meta) // 20))
    segment_size = len(texts_with_meta) // n_segments
    trend_data = []
    for seg_idx in range(n_segments):
        start = seg_idx * segment_size
        end = start + segment_size if seg_idx < n_segments - 1 else len(texts_with_meta)
        seg_tokens: List[str] = []
        for item in texts_with_meta[start:end]:
            seg_tokens.extend(tokenize_korean(item['text']))
        seg_counter = Counter(seg_tokens)
        entry: Dict[str, Any] = {'period': f'구간 {seg_idx + 1}'}
        for kw in top_keywords:
            entry[kw] = seg_counter.get(kw, 0)
        trend_data.append(entry)

    return {
        'type': 'nlp_trend',
        'mode': 'segment',
        'n_segments': n_segments,
        'total_texts': len(texts_with_meta),
        'keywords': top_keywords,
        'trend_data': trend_data,
    }


# ========== 통계 분석 함수 ==========

def analyze_basic_statistics(data: List[Dict], columns: List[str]) -> Dict[str, Any]:
    """기초 통계 분석"""
    df = pd.DataFrame(data)
    results = {}
    
    for col in columns:
        if col not in df.columns:
            continue
        
        series = pd.to_numeric(df[col], errors='coerce').dropna()
        
        if len(series) == 0:
            continue
        
        values = series.values
        results[col] = {
            'count': int(len(values)),
            'mean': float(np.mean(values)),
            'median': float(np.median(values)),
            'std': float(np.std(values, ddof=1)),
            'min': float(np.min(values)),
            'max': float(np.max(values)),
            'q25': float(np.percentile(values, 25)),
            'q75': float(np.percentile(values, 75)),
        }
    
    return {'type': 'basic_statistics', 'results': results}


def analyze_correlation(data: List[Dict], columns: List[str]) -> Dict[str, Any]:
    """상관관계 분석"""
    df = pd.DataFrame(data)
    
    numeric_cols = []
    for col in columns:
        if col in df.columns:
            df[col] = pd.to_numeric(df[col], errors='coerce')
            if df[col].notna().any():
                numeric_cols.append(col)
    
    if len(numeric_cols) < 2:
        raise ValueError('At least 2 numeric columns required')
    
    corr_matrix = df[numeric_cols].corr().to_dict()
    
    return {
        'type': 'correlation',
        'columns': numeric_cols,
        'correlation_matrix': corr_matrix,
    }


def analyze_ttest(data: List[Dict], group_column: str, value_column: str) -> Dict[str, Any]:
    """T-검정 (독립표본)"""
    df = pd.DataFrame(data)
    
    if group_column not in df.columns or value_column not in df.columns:
        raise ValueError('Invalid columns')
    
    df[value_column] = pd.to_numeric(df[value_column], errors='coerce')
    groups = df.groupby(group_column)[value_column].apply(lambda x: x.dropna().values)
    
    if len(groups) < 2:
        raise ValueError('At least 2 groups required')
    
    group_list = list(groups.values)
    
    t_stat, p_value = ttest_ind(group_list[0], group_list[1], equal_var=False)
    
    return {
        'type': 'ttest',
        'group_column': group_column,
        'value_column': value_column,
        't_statistic': float(t_stat),
        'p_value': float(p_value),
        'significant': p_value < 0.05,
        'group_means': {
            str(groups.index[0]): float(np.mean(group_list[0])),
            str(groups.index[1]): float(np.mean(group_list[1])),
        },
    }


def analyze_anova(data: List[Dict], group_column: str, value_column: str) -> Dict[str, Any]:
    """ANOVA 분석 (일원분산분석)"""
    df = pd.DataFrame(data)
    
    if group_column not in df.columns or value_column not in df.columns:
        raise ValueError('Invalid columns')
    
    df[value_column] = pd.to_numeric(df[value_column], errors='coerce')
    groups = df.groupby(group_column)[value_column].apply(lambda x: x.dropna().values)
    
    if len(groups) < 2:
        raise ValueError('At least 2 groups required')
    
    group_list = list(groups.values)
    
    f_stat, p_value = f_oneway(*group_list)
    
    return {
        'type': 'anova',
        'group_column': group_column,
        'value_column': value_column,
        'f_statistic': float(f_stat),
        'p_value': float(p_value),
        'significant': p_value < 0.05,
        'group_means': {
            str(groups.index[i]): float(np.mean(group_list[i]))
            for i in range(len(groups))
        },
    }


def analyze_chi_square(data: List[Dict], column1: str, column2: str) -> Dict[str, Any]:
    """카이제곱 검정"""
    df = pd.DataFrame(data)
    
    if column1 not in df.columns or column2 not in df.columns:
        raise ValueError('Invalid columns')
    
    contingency_table = pd.crosstab(df[column1], df[column2])
    
    chi2, p_value, dof, expected = chi2_contingency(contingency_table)
    
    return {
        'type': 'chi_square',
        'column1': column1,
        'column2': column2,
        'chi2_statistic': float(chi2),
        'p_value': float(p_value),
        'degrees_of_freedom': int(dof),
        'significant': p_value < 0.05,
        'contingency_table': contingency_table.to_dict(),
    }


def analyze_regression(data: List[Dict], x_column: str, y_column: str) -> Dict[str, Any]:
    """선형 회귀 분석"""
    df = pd.DataFrame(data)
    
    if x_column not in df.columns or y_column not in df.columns:
        raise ValueError('Invalid columns')
    
    df[x_column] = pd.to_numeric(df[x_column], errors='coerce')
    df[y_column] = pd.to_numeric(df[y_column], errors='coerce')
    df = df.dropna(subset=[x_column, y_column])
    
    if len(df) < 2:
        raise ValueError('At least 2 data points required')
    
    X = df[[x_column]].values
    y = df[y_column].values
    
    model = LinearRegression()
    model.fit(X, y)
    
    r_squared = model.score(X, y)
    
    return {
        'type': 'regression',
        'x_column': x_column,
        'y_column': y_column,
        'coefficient': float(model.coef_[0]),
        'intercept': float(model.intercept_),
        'r_squared': float(r_squared),
        'equation': f'y = {model.coef_[0]:.4f}x + {model.intercept_:.4f}',
    }


def analyze_clustering(data: List[Dict], feature_columns: List[str], method: str = 'kmeans', n_clusters: int = 3) -> Dict[str, Any]:
    """클러스터링 분석"""
    df = pd.DataFrame(data)
    
    for col in feature_columns:
        if col not in df.columns:
            raise ValueError(f'Column {col} not found')
        df[col] = pd.to_numeric(df[col], errors='coerce')
    
    df = df[feature_columns].dropna()
    
    if len(df) < n_clusters:
        raise ValueError(f'At least {n_clusters} data points required')
    
    scaler = StandardScaler()
    X_scaled = scaler.fit_transform(df)
    
    if method == 'kmeans':
        model = KMeans(n_clusters=n_clusters, random_state=42, n_init=10)
    elif method == 'dbscan':
        model = DBSCAN(eps=0.5, min_samples=5)
    else:
        raise ValueError(f'Unknown clustering method: {method}')
    
    labels = model.fit_predict(X_scaled)
    
    unique_labels = np.unique(labels)
    cluster_sizes = {int(label): int(np.sum(labels == label)) for label in unique_labels}
    
    return {
        'type': 'clustering',
        'method': method,
        'n_clusters': len(unique_labels),
        'labels': labels.tolist(),
        'cluster_sizes': cluster_sizes,
    }


def analyze_gap_filling(data: List[Dict], date_column: str, value_column: str, 
                        method: str = 'linear', freq: Optional[str] = None) -> Dict[str, Any]:
    """시계열 갭 채우기 (선형 보간법)
    
    Args:
        data: 시계열 데이터
        date_column: 날짜 컬럼명
        value_column: 값 컬럼명
        method: 보간 방법 ('linear', 'ffill', 'bfill', 'nearest')
        freq: 시간 간격 (자동 감지 또는 'D', 'H', 'W' 등)
    
    Returns:
        갭이 채워진 데이터 및 통계
    """
    df = pd.DataFrame(data)
    
    if date_column not in df.columns:
        raise ValueError(f"날짜 컬럼 '{date_column}'을(를) 찾을 수 없습니다")
    if value_column not in df.columns:
        raise ValueError(f"값 컬럼 '{value_column}'을(를) 찾을 수 없습니다")
    
    df[date_column] = pd.to_datetime(df[date_column], errors='coerce')
    df[value_column] = pd.to_numeric(df[value_column], errors='coerce')
    
    df = df.dropna(subset=[date_column])
    df = df.sort_values(date_column)
    
    original_count = len(df)
    original_nulls = df[value_column].isna().sum()
    
    df = df.set_index(date_column)
    
    if freq is None:
        if len(df) >= 2:
            time_diffs = df.index.to_series().diff().dropna()
            median_diff = time_diffs.median()
            
            if median_diff <= pd.Timedelta(hours=1):
                freq = 'h'
            elif median_diff <= pd.Timedelta(days=1):
                freq = 'D'
            elif median_diff <= pd.Timedelta(weeks=1):
                freq = 'W'
            else:
                freq = 'ME'
        else:
            freq = 'D'
    
    full_range = pd.date_range(start=df.index.min(), end=df.index.max(), freq=freq)
    df_reindexed = df.reindex(full_range)
    
    gaps_count = df_reindexed[value_column].isna().sum() - original_nulls
    
    if method == 'linear':
        df_filled = df_reindexed.copy()
        df_filled[value_column] = df_filled[value_column].interpolate(method='linear')
    elif method == 'ffill':
        df_filled = df_reindexed.ffill()
    elif method == 'bfill':
        df_filled = df_reindexed.bfill()
    elif method == 'nearest':
        df_filled = df_reindexed.copy()
        df_filled[value_column] = df_filled[value_column].interpolate(method='nearest')
    else:
        df_filled = df_reindexed.copy()
        df_filled[value_column] = df_filled[value_column].interpolate(method='linear')
    
    df_filled = df_filled.reset_index()
    df_filled = df_filled.rename(columns={'index': date_column})
    
    # 원본 데이터에서 실제 값이 있는 날짜만 추적
    original_valid_dates = set(df[df[value_column].notna()].index) if value_column in df.columns else set()
    
    filled_data = []
    interpolated_count = 0
    
    for idx, row in df_filled.iterrows():
        date_val = row[date_column]
        # 원본 데이터에 없거나, 원본 데이터에서 NaN이었던 경우 모두 보간으로 표시
        is_interpolated = date_val not in original_valid_dates
        if is_interpolated and pd.notna(row[value_column]):
            interpolated_count += 1
        
        filled_data.append({
            date_column: date_val.isoformat() if hasattr(date_val, 'isoformat') else str(date_val),
            value_column: float(row[value_column]) if pd.notna(row[value_column]) else None,
            'is_interpolated': is_interpolated
        })
    
    return {
        'type': 'gap_filling',
        'method': method,
        'frequency': freq,
        'original_count': int(original_count),
        'filled_count': len(filled_data),
        'gaps_detected': interpolated_count,
        'gaps_filled': interpolated_count,
        'date_column': date_column,
        'value_column': value_column,
        'data': filled_data,
        'summary': {
            'original_rows': int(len(original_valid_dates)),
            'total_rows_after_fill': len(filled_data),
            'interpolated_rows': interpolated_count,
            'fill_percentage': round(interpolated_count / len(filled_data) * 100, 2) if len(filled_data) > 0 else 0
        }
    }


# ========== API 엔드포인트 ==========

@app.get("/", response_model=HealthResponse)
async def root():
    """루트 엔드포인트 - 서비스 정보"""
    return {
        "status": "online",
        "version": "1.0.0",
        "available_analyses": [
            "basic_statistics",
            "correlation",
            "ttest",
            "anova",
            "chi_square",
            "regression",
            "clustering",
            "gap_filling"
        ]
    }


@app.get("/health", response_model=HealthResponse)
async def health():
    """헬스 체크"""
    return {
        "status": "healthy",
        "version": "1.0.0",
        "available_analyses": [
            "basic_statistics",
            "correlation",
            "ttest",
            "anova",
            "chi_square",
            "regression",
            "clustering",
            "gap_filling"
        ]
    }


@app.post("/analyze", response_model=AnalysisResponse)
async def analyze(request: AnalysisRequest):
    """통계 분석 실행"""
    try:
        analysis_type = request.type
        data = request.data
        params = request.params
        
        if not data:
            raise ValueError('No data provided')
        
        # 분석 타입에 따라 적절한 함수 호출
        if analysis_type == 'basic_statistics':
            result = analyze_basic_statistics(data, params.get('columns', []))
        
        elif analysis_type == 'correlation':
            result = analyze_correlation(data, params.get('columns', []))
        
        elif analysis_type == 'ttest':
            result = analyze_ttest(
                data,
                params.get('group_column'),
                params.get('value_column')
            )
        
        elif analysis_type == 'anova':
            result = analyze_anova(
                data,
                params.get('group_column'),
                params.get('value_column')
            )
        
        elif analysis_type == 'chi_square':
            result = analyze_chi_square(
                data,
                params.get('column1'),
                params.get('column2')
            )
        
        elif analysis_type == 'regression':
            result = analyze_regression(
                data,
                params.get('x_column'),
                params.get('y_column')
            )
        
        elif analysis_type == 'clustering':
            result = analyze_clustering(
                data,
                params.get('feature_columns', []),
                params.get('method', 'kmeans'),
                params.get('n_clusters', 3)
            )
        
        elif analysis_type == 'gap_filling':
            result = analyze_gap_filling(
                data,
                params.get('date_column'),
                params.get('value_column'),
                params.get('method', 'linear'),
                params.get('freq')
            )
        
        elif analysis_type == 'text_statistics':
            result = analyze_text_statistics(data)
        
        elif analysis_type == 'text_frequency':
            result = analyze_text_frequency(data, params.get('top_n', 15))
        
        elif analysis_type == 'keywords_tfidf':
            result = analyze_keywords_tfidf(data, params.get('top_n', 10))
        
        elif analysis_type == 'nlp_entity':
            result = analyze_nlp_entity(data, params.get('top_n', 15))
        
        elif analysis_type == 'nlp_sentiment_keywords':
            result = analyze_nlp_sentiment_keywords(data, params.get('top_n', 15))
        
        elif analysis_type == 'nlp_topic':
            result = analyze_nlp_topic(
                data,
                params.get('n_topics', 5),
                params.get('top_words', 8),
            )
        
        elif analysis_type == 'nlp_association':
            result = analyze_nlp_association(
                data,
                params.get('target_words', None),
                params.get('top_n', 10),
                params.get('window_size', 5),
            )
        
        elif analysis_type == 'nlp_trend':
            result = analyze_nlp_trend(
                data,
                params.get('date_col', None),
                params.get('period', 'month'),
                params.get('top_n', 10),
            )
        
        else:
            raise ValueError(f'Unknown analysis type: {analysis_type}')
        
        return AnalysisResponse(success=True, result=result)
        
    except Exception as e:
        return AnalysisResponse(success=False, error=str(e))


@app.post("/analyze_dataset", response_model=AnalysisResponse)
async def analyze_dataset(request: DatasetAnalysisRequest):
    """Dataset ID 기반 통계 분석 실행 (성능 최적화)
    
    데이터베이스에서 dataset_id로 직접 데이터를 조회하여 분석합니다.
    대용량 데이터 전송 없이 ID만 전송하므로 훨씬 빠릅니다.
    """
    try:
        analysis_type = request.type
        dataset_id = request.dataset_id
        params = request.params
        
        print(f"[DatasetAnalysis] Fetching dataset: {dataset_id}")
        
        # DB에서 데이터 직접 조회 (범용 분석 - 컬럼 매핑 비적용)
        data = fetch_dataset_from_db(dataset_id, apply_mapping=False)
        
        print(f"[DatasetAnalysis] Loaded {len(data)} rows for {analysis_type} analysis")
        
        # 분석 타입에 따라 적절한 함수 호출
        if analysis_type == 'basic_statistics':
            result = analyze_basic_statistics(data, params.get('columns', []))
        
        elif analysis_type == 'correlation':
            result = analyze_correlation(data, params.get('columns', []))
        
        elif analysis_type == 'ttest':
            result = analyze_ttest(
                data,
                params.get('group_column'),
                params.get('value_column')
            )
        
        elif analysis_type == 'anova':
            result = analyze_anova(
                data,
                params.get('group_column'),
                params.get('value_column')
            )
        
        elif analysis_type == 'chi_square':
            result = analyze_chi_square(
                data,
                params.get('column1'),
                params.get('column2')
            )
        
        elif analysis_type == 'regression':
            result = analyze_regression(
                data,
                params.get('x_column'),
                params.get('y_column')
            )
        
        elif analysis_type == 'clustering':
            result = analyze_clustering(
                data,
                params.get('feature_columns', []),
                params.get('method', 'kmeans'),
                params.get('n_clusters', 3)
            )
        
        elif analysis_type == 'gap_filling':
            result = analyze_gap_filling(
                data,
                params.get('date_column'),
                params.get('value_column'),
                params.get('method', 'linear'),
                params.get('freq')
            )
        
        else:
            raise ValueError(f'Unknown analysis type: {analysis_type}')
        
        print(f"[DatasetAnalysis] Analysis completed successfully")
        return AnalysisResponse(success=True, result=result)
        
    except Exception as e:
        print(f"[DatasetAnalysis] Error: {str(e)}")
        return AnalysisResponse(success=False, error=str(e))


# ========== 건강검진 분석 엔드포인트 ==========

def convert_numpy_types(obj):
    """numpy 타입을 Python 네이티브 타입으로 변환"""
    if isinstance(obj, np.bool_):
        return bool(obj)
    elif isinstance(obj, np.integer):
        return int(obj)
    elif isinstance(obj, np.floating):
        return float(obj)
    elif isinstance(obj, np.ndarray):
        return obj.tolist()
    elif isinstance(obj, dict):
        return {key: convert_numpy_types(value) for key, value in obj.items()}
    elif isinstance(obj, list):
        return [convert_numpy_types(item) for item in obj]
    return obj


def generate_health_heatmap_data(
    contingency_table: pd.DataFrame,
    std_residuals: pd.DataFrame,
    row_var: str,
    col_var: str,
    item_name: str
) -> Dict[str, Any]:
    """
    건강검진 카이제곱 분석용 히트맵 데이터 생성
    
    Args:
        contingency_table: 교차표
        std_residuals: 표준화 잔차 DataFrame
        row_var: 행 변수명 (연령대/부서)
        col_var: 열 변수명 (질환 상태)
        item_name: 검진 항목명
    
    Returns:
        히트맵 시각화 데이터
    """
    var_names = {
        '연령대_표준': '연령대',
        '부서_표준': '부서',
        '연령대': '연령대',
        '부서': '부서'
    }
    
    cells = []
    for i, row_label in enumerate(contingency_table.index):
        for j, col_label in enumerate(contingency_table.columns):
            observed = int(contingency_table.iloc[i, j])
            residual = float(std_residuals.iloc[i, j])
            
            color_intensity = max(-4, min(4, residual))
            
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
                "color_intensity": round(color_intensity, 2),
                "interpretation": interpretation,
                "highlight": highlight
            })
    
    row_categories = [str(x) for x in contingency_table.index.tolist()]
    col_categories = [str(x) for x in contingency_table.columns.tolist()]
    
    highlight_cells = [c for c in cells if c["highlight"] != "normal"]
    highlight_cells.sort(key=lambda x: abs(x["residual"]), reverse=True)
    
    row_var_display = var_names.get(row_var, row_var)
    clean_item = item_name.replace('_범주', '').replace('_특수', '')
    
    return {
        "type": "chi_square_heatmap",
        "title": f"{row_var_display} vs {clean_item} 연관성 분석",
        "row_variable": row_var_display,
        "col_variable": clean_item,
        "row_categories": row_categories,
        "col_categories": col_categories,
        "cells": cells,
        "highlight_cells": highlight_cells[:8],
        "legend": {
            "title": "표준화 잔차",
            "description": "빨간색: 기대치보다 높음 | 파란색: 기대치보다 낮음",
            "scale": [-4, -2, 0, 2, 4],
            "colors": ["#2563eb", "#93c5fd", "#f5f5f5", "#fca5a5", "#dc2626"]
        }
    }


@app.post("/health_checkup/chi_square", response_model=ChiSquareResponse)
async def chi_square_test(request: ChiSquareRequest):
    """
    건강검진 카이제곱 검정 (독립성 검정)
    
    연령대/부서와 질환 간의 독립성을 검정합니다.
    데이터는 이미 전처리된 상태여야 합니다 (범주형 변수 포함).
    본페로니 교정을 적용하여 다중검정 문제를 보정합니다.
    """
    try:
        if not request.data:
            raise ValueError("데이터가 비어있습니다")
        
        df = pd.DataFrame(request.data)
        
        # 필수 컬럼 확인
        if request.independent_var not in df.columns:
            raise ValueError(f"독립변수 '{request.independent_var}'가 데이터에 없습니다")
        
        # 분석 설정
        config = HealthItemConfig()
        analyzer = ChiSquareAnalyzer(config=config)
        
        # 종속변수 설정 (지정되지 않으면 일반 건강검진 항목 사용)
        dependent_vars = request.dependent_vars
        if not dependent_vars:
            # 데이터에 존재하는 항목만 필터링
            dependent_vars = [
                var for var in config.general_health_items 
                if var in df.columns
            ]
        
        if not dependent_vars:
            raise ValueError("분석할 종속변수가 없습니다")
        
        # 카이제곱 검정 수행
        results = analyzer.perform_chi_square_test(
            df, request.independent_var, dependent_vars, request.test_name
        )
        
        # 본페로니 교정 적용
        n_tests = len(results)
        bonferroni_alpha = 0.05 / n_tests if n_tests > 0 else 0.05
        bonferroni_significant_count = sum(1 for r in results if r.p_value < bonferroni_alpha)
        
        # 결과를 Python 네이티브 타입으로 변환
        test_results = []
        heatmap_data_list = []
        
        for r in results:
            # 본페로니 교정 후 유의성 판단
            bonferroni_significant = r.p_value < bonferroni_alpha
            
            # Cramér's V 해석
            cramers_v = r.cramers_v
            if cramers_v >= 0.5:
                association_strength = "강한 연관성"
            elif cramers_v >= 0.3:
                association_strength = "중간 연관성"
            elif cramers_v >= 0.1:
                association_strength = "약한 연관성"
            else:
                association_strength = "매우 약한 연관성"
            
            # 히트맵 데이터 생성 (유의한 결과에 대해서만)
            heatmap_data = None
            if r.p_value < 0.05 and r.contingency_table is not None and r.std_residuals is not None:
                heatmap_data = generate_health_heatmap_data(
                    r.contingency_table,
                    r.std_residuals,
                    request.independent_var,
                    r.item,
                    r.item
                )
                heatmap_data_list.append(heatmap_data)
            
            test_results.append({
                'item': r.item,
                'chi2_stat': convert_numpy_types(r.chi2_stat),
                'p_value': convert_numpy_types(r.p_value),
                'cramers_v': convert_numpy_types(r.cramers_v),
                'association_strength': association_strength,
                'dof': convert_numpy_types(r.dof),
                'significant': r.p_value < 0.05,
                'bonferroni_significant': bonferroni_significant,
                'high_risk_groups': convert_numpy_types(r.high_risk_groups),
                'heatmap_data': heatmap_data
            })
        
        return ChiSquareResponse(
            success=True,
            total_tests=len(results),
            significant_count=sum(1 for r in results if r.p_value < 0.05),
            bonferroni_alpha=bonferroni_alpha,
            bonferroni_significant_count=bonferroni_significant_count,
            test_results=test_results
        )
    
    except Exception as e:
        return ChiSquareResponse(
            success=False,
            total_tests=0,
            significant_count=0,
            bonferroni_alpha=0.05,
            bonferroni_significant_count=0,
            test_results=[],
            error=str(e)
        )


@app.post("/health_checkup/anova", response_model=ANOVAResponse)
async def anova_analysis(request: ANOVARequest):
    """
    건강검진 ANOVA 이원분산분석 + Tukey HSD 사후검정
    
    연령대와 부서가 질환에 미치는 영향 및 상호작용을 분석합니다.
    상호작용이 유의한 경우 Tukey HSD 사후검정으로 고위험/저위험 그룹을 식별합니다.
    데이터는 '연령대', '부서_표준', 질환 수치 컬럼을 포함해야 합니다.
    """
    try:
        if not request.data:
            raise ValueError("데이터가 비어있습니다")
        
        df = pd.DataFrame(request.data)
        
        # 필수 컬럼 확인
        required_cols = ['연령대', '부서_표준']
        missing_cols = [col for col in required_cols if col not in df.columns]
        if missing_cols:
            raise ValueError(f"필수 컬럼이 없습니다: {missing_cols}")
        
        # 연령대_부서_조합 컬럼 생성 (Tukey HSD 사후검정용)
        df['연령대_부서_조합'] = df['연령대'].astype(str) + '_' + df['부서_표준'].astype(str)
        
        # 분석 설정
        analyzer = HealthANOVAAnalyzer(config=ANOVAHealthDataConfig())
        
        # 질병 컬럼 설정
        disease_columns = request.disease_columns
        if not disease_columns:
            disease_columns = [
                col for col in analyzer.config.all_diseases 
                if col in df.columns
            ]
        
        if not disease_columns:
            raise ValueError("분석할 질병 컬럼이 없습니다")
        
        # 각 질병에 대해 ANOVA 수행
        anova_results = []
        tukey_results = []
        
        for disease_col in disease_columns:
            result = analyzer.perform_two_way_anova(df, disease_col)
            if result:
                # 효과 해석
                interpretation = []
                if result.age_significant and result.dept_significant:
                    if result.interaction_significant:
                        interpretation.append("연령대와 부서의 상호작용 효과가 존재")
                    else:
                        interpretation.append("연령대와 부서 각각 독립적 효과")
                elif result.age_significant:
                    interpretation.append("연령대 효과만 유의")
                elif result.dept_significant:
                    interpretation.append("부서 효과만 유의")
                else:
                    interpretation.append("유의한 효과 없음")
                
                anova_results.append({
                    'disease': disease_col,
                    'age_effect_p': convert_numpy_types(result.age_effect_p),
                    'dept_effect_p': convert_numpy_types(result.dept_effect_p),
                    'interaction_p': convert_numpy_types(result.interaction_p),
                    'age_significant': bool(result.age_significant),
                    'dept_significant': bool(result.dept_significant),
                    'interaction_significant': bool(result.interaction_significant),
                    'sample_size': int(result.sample_size),
                    'interpretation': ' / '.join(interpretation)
                })
                
                # Tukey HSD 사후검정 (상호작용이 유의한 경우에만)
                if request.include_tukey and result.interaction_significant:
                    try:
                        tukey_result, clean_data = analyzer.perform_tukey_hsd(df, disease_col)
                        if tukey_result and clean_data is not None:
                            tukey_analysis = analyzer.analyze_tukey_results(tukey_result, clean_data, disease_col)
                            if tukey_analysis:
                                tukey_results.append({
                                    'disease': disease_col,
                                    'overall_mean': convert_numpy_types(tukey_analysis.overall_mean),
                                    'high_risk_groups': convert_numpy_types(tukey_analysis.high_risk),
                                    'low_risk_groups': convert_numpy_types(tukey_analysis.low_risk),
                                    'significant_pairs_count': len(tukey_analysis.significant_pairs) if tukey_analysis.significant_pairs is not None else 0
                                })
                    except Exception as e:
                        print(f"Tukey HSD 분석 중 오류 ({disease_col}): {str(e)}")
                        continue
        
        return ANOVAResponse(
            success=True,
            total_tests=len(anova_results),
            significant_interactions=sum(
                1 for r in anova_results if r['interaction_significant']
            ),
            anova_results=anova_results,
            tukey_results=tukey_results if tukey_results else None
        )
    
    except Exception as e:
        return ANOVAResponse(
            success=False,
            total_tests=0,
            significant_interactions=0,
            anova_results=[],
            tukey_results=None,
            error=str(e)
        )


@app.post("/health_checkup/proportion_test", response_model=ProportionTestResponse)
async def proportion_test(request: ProportionTestRequest):
    """
    건강검진 비율검정 (SR직원 vs 국가평균)
    
    SR직원과 국가평균 간의 질환 발생 비율 차이를 검정합니다.
    데이터는 '연령대', '집단', '질환', '수검인원', '의심인원' 컬럼을 포함해야 합니다.
    """
    try:
        if not request.data:
            raise ValueError("데이터가 비어있습니다")
        
        df = pd.DataFrame(request.data)
        
        # 필수 컬럼 확인
        required_cols = ['연령대', '집단', '질환', '수검인원', '의심인원']
        missing_cols = [col for col in required_cols if col not in df.columns]
        if missing_cols:
            raise ValueError(f"필수 컬럼이 없습니다: {missing_cols}")
        
        # 임시 파일로 저장
        with tempfile.NamedTemporaryFile(mode='w', suffix='.csv', delete=False) as tmp:
            df.to_csv(tmp.name, index=False)
            temp_path = tmp.name
        
        try:
            # 분석 수행
            analyzer = ProportionAnalyzer(data_path=temp_path)
            analyzer.load_data()
            results = analyzer.perform_proportion_tests()
            
            # 결과를 Python 네이티브 타입으로 변환
            test_results = []
            for r in results:
                test_results.append({
                    'age_group': str(r.age_group),
                    'disease': str(r.disease),
                    'sr_total': int(r.sr_total),
                    'sr_suspected': int(r.sr_suspected),
                    'sr_rate': convert_numpy_types(r.sr_rate),
                    'national_total': int(r.national_total),
                    'national_suspected': int(r.national_suspected),
                    'national_rate': convert_numpy_types(r.national_rate),
                    'z_statistic': convert_numpy_types(r.z_statistic),
                    'p_value': convert_numpy_types(r.p_value),
                    'effect_size': convert_numpy_types(r.effect_size),
                    'significance_level': str(r.significance_level),
                    'rate_difference': convert_numpy_types(r.rate_difference)
                })
            
            bonferroni_alpha = 0.05 / len(results) if results else 0.0
            
            return ProportionTestResponse(
                success=True,
                total_tests=len(results),
                significant_count=sum(1 for r in results if r.p_value < 0.05),
                bonferroni_alpha=bonferroni_alpha,
                test_results=test_results
            )
        
        finally:
            # 임시 파일 삭제
            if os.path.exists(temp_path):
                os.unlink(temp_path)
    
    except Exception as e:
        return ProportionTestResponse(
            success=False,
            total_tests=0,
            significant_count=0,
            bonferroni_alpha=0.0,
            test_results=[],
            error=str(e)
        )


# ========== 고객구매패턴 분석 엔드포인트 ==========

@app.post("/customer/patterns", response_model=CustomerPatternsResponse)
async def analyze_customer_patterns(request: CustomerAnalysisRequest):
    """
    고객 구매 패턴 분석
    
    노선별, 연령대별, 요일별, 열차등급별 구매 패턴을 분석합니다.
    """
    try:
        # 데이터 로드
        if request.dataset_id:
            raw_data = fetch_dataset_from_db(request.dataset_id)
            # DB에서 온 데이터는 dict 배열, 이를 리스트 배열로 변환
            if raw_data and isinstance(raw_data[0], dict):
                columns = list(raw_data[0].keys())
                data = [[row.get(col, '') for col in columns] for row in raw_data]
            else:
                raise ValueError("Invalid data format from database")
        elif request.data and request.columns:
            data = request.data
            columns = request.columns
        else:
            raise ValueError("Either dataset_id or (data + columns) must be provided")
        
        # 전처리
        preprocessor = CustomerDataPreprocessor(data, columns)
        validation = preprocessor.validate_schema()
        
        if not validation["valid"]:
            raise ValueError(f"Schema validation failed: missing columns {validation['missing_columns']}")
        
        df = preprocessor.preprocess()
        
        # 패턴 분석
        analyzer = PatternAnalyzer(df)
        patterns = analyzer.analyze_all_patterns()
        
        # numpy 타입을 Python 네이티브 타입으로 변환
        patterns = convert_numpy_types(patterns)
        
        return CustomerPatternsResponse(
            success=True,
            route_patterns=patterns.get("route_patterns"),
            age_patterns=patterns.get("age_patterns"),
            weekday_patterns=patterns.get("weekday_patterns"),
            class_patterns=patterns.get("class_patterns"),
            station_patterns=patterns.get("station_patterns"),
            overall_summary=patterns.get("overall_summary"),
        )
    
    except Exception as e:
        return CustomerPatternsResponse(
            success=False,
            error=str(e)
        )


@app.post("/customer/lead-time", response_model=CustomerLeadTimeResponse)
async def analyze_lead_time(request: CustomerAnalysisRequest):
    """
    예약 리드타임 분석
    
    예약 리드타임 분포, 피크 시간대, 노선별/연령대별 패턴을 분석합니다.
    """
    try:
        # 데이터 로드
        if request.dataset_id:
            raw_data = fetch_dataset_from_db(request.dataset_id)
            if raw_data and isinstance(raw_data[0], dict):
                columns = list(raw_data[0].keys())
                data = [[row.get(col, '') for col in columns] for row in raw_data]
            else:
                raise ValueError("Invalid data format from database")
        elif request.data and request.columns:
            data = request.data
            columns = request.columns
        else:
            raise ValueError("Either dataset_id or (data + columns) must be provided")
        
        # 전처리
        preprocessor = CustomerDataPreprocessor(data, columns)
        validation = preprocessor.validate_schema()
        
        if not validation["valid"]:
            raise ValueError(f"Schema validation failed: missing columns {validation['missing_columns']}")
        
        df = preprocessor.preprocess()
        
        # 리드타임 분석
        analyzer = LeadTimeAnalyzer(df)
        analysis = analyzer.analyze_lead_time()
        
        # numpy 타입을 Python 네이티브 타입으로 변환
        analysis = convert_numpy_types(analysis)
        
        return CustomerLeadTimeResponse(
            success=True,
            distribution=analysis.get("distribution"),
            peak_windows=analysis.get("peak_windows"),
            by_route=analysis.get("by_route"),
            by_age=analysis.get("by_age"),
            anomalies=analysis.get("anomalies"),
            recommendations=analysis.get("recommendations"),
        )
    
    except Exception as e:
        return CustomerLeadTimeResponse(
            success=False,
            error=str(e)
        )


@app.post("/customer/segments", response_model=CustomerSegmentationResponse)
async def segment_customers(request: CustomerSegmentationRequest):
    """
    고객 세분화 (클러스터링)
    
    K-Means 또는 DBSCAN을 사용하여 고객을 세분화하고 프로필을 생성합니다.
    """
    try:
        # 데이터 로드
        if request.dataset_id:
            raw_data = fetch_dataset_from_db(request.dataset_id)
            if raw_data and isinstance(raw_data[0], dict):
                columns = list(raw_data[0].keys())
                data = [[row.get(col, '') for col in columns] for row in raw_data]
            else:
                raise ValueError("Invalid data format from database")
        elif request.data and request.columns:
            data = request.data
            columns = request.columns
        else:
            raise ValueError("Either dataset_id or (data + columns) must be provided")
        
        # 전처리
        preprocessor = CustomerDataPreprocessor(data, columns)
        validation = preprocessor.validate_schema()
        
        if not validation["valid"]:
            raise ValueError(f"Schema validation failed: missing columns {validation['missing_columns']}")
        
        df = preprocessor.preprocess()
        
        # 세분화 분석
        segmentor = CustomerSegmentation(df)
        result = segmentor.segment_customers(
            method=request.method,
            n_clusters=request.n_clusters
        )
        
        if "error" in result:
            raise ValueError(result["error"])
        
        # numpy 타입을 Python 네이티브 타입으로 변환
        result = convert_numpy_types(result)
        
        return CustomerSegmentationResponse(
            success=True,
            method=result.get("method"),
            n_clusters=result.get("n_clusters"),
            cluster_sizes=result.get("cluster_sizes"),
            cluster_profiles=result.get("cluster_profiles"),
            labels=result.get("labels"),
        )
    
    except Exception as e:
        return CustomerSegmentationResponse(
            success=False,
            error=str(e)
        )


# ========== 고객구매패턴 추가 분석 엔드포인트 ==========

@app.post("/customer/did")
async def did_analysis(request: DIDAnalysisRequest):
    """
    이중차분법(Difference-in-Differences) 분석
    
    마케팅(할인) 효과를 측정하기 위한 통계적 기법
    처치집단(할인 받은 그룹)과 대조집단(할인 받지 않은 그룹) 비교
    
    필수 파라미터:
        - outcome_col: 종속변수 (예: 운송수익, fare)
        - treatment_col: 처치 여부 (0: 미할인, 1: 할인)
        - period_col: 기간 (0: 할인 전, 1: 할인 중/후)
    
    선택 파라미터:
        - group_col: 그룹 변수 (예: 노선) - 노선별 효과 분석
        - control_vars: 통제변수 목록
    """
    try:
        # 데이터 로드
        if request.dataset_id:
            raw_data = fetch_dataset_from_db(request.dataset_id)
            df = pd.DataFrame(raw_data)
        elif request.data:
            df = pd.DataFrame(request.data)
        else:
            raise ValueError("data 또는 dataset_id가 필요합니다")
        
        if len(df) < 100:
            raise ValueError("DID 분석을 위해 최소 100개 이상의 데이터가 필요합니다")
        
        # DID 분석 수행
        analyzer = DifferenceInDifferencesAnalyzer(df)
        result = analyzer.analyze(
            outcome_col=request.outcome_col,
            treatment_col=request.treatment_col,
            period_col=request.period_col,
            group_col=request.group_col,
            control_vars=request.control_vars
        )
        
        if "error" in result:
            raise ValueError(result["error"])
        
        result = convert_numpy_types(result)
        
        return {"success": True, **result}
    
    except Exception as e:
        return {"success": False, "error": str(e)}


@app.post("/customer/rfm")
async def rfm_analysis(request: RFMAnalysisRequest):
    """
    RFM (Recency-Frequency-Monetary) 분석
    
    고객 세분화를 위한 구매 행동 분석:
    - Recency: 최근 구매일로부터의 일수
    - Frequency: 총 구매 횟수
    - Monetary: 총 구매 금액
    
    필수 파라미터:
        - customer_id_col: 고객 ID 컬럼
        - purchase_date_col: 구매일자 컬럼
        - amount_col: 구매금액 컬럼
    
    선택 파라미터:
        - n_clusters: 군집 수 (기본: 6)
        - find_optimal: 최적 군집 수 자동 탐색 (기본: False)
    """
    try:
        # 데이터 로드
        if request.dataset_id:
            raw_data = fetch_dataset_from_db(request.dataset_id)
            df = pd.DataFrame(raw_data)
        elif request.data:
            df = pd.DataFrame(request.data)
        else:
            raise ValueError("data 또는 dataset_id가 필요합니다")
        
        if len(df) < 50:
            raise ValueError("RFM 분석을 위해 최소 50개 이상의 데이터가 필요합니다")
        
        # RFM 분석 수행
        analyzer = RFMAnalyzer(df)
        rfm_result = analyzer.calculate_rfm(
            customer_id_col=request.customer_id_col,
            purchase_date_col=request.purchase_date_col,
            amount_col=request.amount_col
        )
        
        if "error" in rfm_result:
            raise ValueError(rfm_result["error"])
        
        result = {"rfm_analysis": rfm_result}
        
        # 최적 군집 수 찾기
        if request.find_optimal:
            optimal_result = analyzer.find_optimal_clusters()
            if "error" not in optimal_result:
                result["optimal_clusters"] = optimal_result
        
        # RFM 기반 군집화
        cluster_result = analyzer.cluster_rfm(n_clusters=request.n_clusters)
        if "error" not in cluster_result:
            result["clustering"] = cluster_result
        
        result = convert_numpy_types(result)
        
        return {"success": True, **result}
    
    except Exception as e:
        return {"success": False, "error": str(e)}


@app.post("/customer/chi_square")
async def customer_chi_square_analysis(request: CustomerChiSquareRequest):
    """
    고객 패턴 카이제곱 분석
    
    연령대와 다양한 이용패턴 간의 연관성 분석:
    - 권역별 이용패턴
    - 주중/주말 이용패턴
    - 계절별 이용패턴
    - 거리별 이용패턴
    - 노선별 이용패턴
    
    필수 파라미터:
        - age_col: 연령대 컬럼 (기본: 'age_group')
    
    선택 파라미터:
        - target_cols: 분석 대상 컬럼 목록
          (기본: region, weekday_type, season, distance_category, route)
    
    결과:
        - 각 변수별 카이제곱 통계량, p-value, Cramér's V
        - 본페로니 교정 적용 결과
        - 연관성 강도 해석
    """
    try:
        # 데이터 로드
        if request.dataset_id:
            raw_data = fetch_dataset_from_db(request.dataset_id)
            df = pd.DataFrame(raw_data)
        elif request.data:
            df = pd.DataFrame(request.data)
        else:
            raise ValueError("data 또는 dataset_id가 필요합니다")
        
        if len(df) < 100:
            raise ValueError("카이제곱 분석을 위해 최소 100개 이상의 데이터가 필요합니다")
        
        # 카이제곱 분석 수행
        analyzer = CustomerPatternChiSquareAnalyzer(df)
        result = analyzer.analyze_all_patterns(
            age_col=request.age_col,
            target_cols=request.target_cols
        )
        
        if "error" in result:
            raise ValueError(result["error"])
        
        # 본페로니 교정 적용
        if result.get("summary"):
            bonferroni_result = analyzer.bonferroni_correction(
                [result["detailed_results"][k] for k in result["detailed_results"]]
            )
            result["bonferroni_correction"] = bonferroni_result
        
        result = convert_numpy_types(result)
        
        return {"success": True, **result}
    
    except Exception as e:
        return {"success": False, "error": str(e)}


@app.post("/customer/optimal_clusters")
async def find_optimal_clusters(request: OptimalClusterRequest):
    """
    최적 군집 수 결정 (엘보우 기법 + 실루엣 점수)
    
    K-Means 군집화를 위한 최적 K 값 추천:
    - 엘보우 기법(Elbow Method): 관성(Inertia) 감소율 분석
    - 실루엣 점수(Silhouette Score): 군집 분리도 평가
    
    필수 파라미터:
        - data 또는 dataset_id
    
    선택 파라미터:
        - max_clusters: 최대 군집 수 (기본: 10)
        - feature_cols: 사용할 특성 컬럼 목록
    
    결과:
        - 엘보우 추천 K
        - 실루엣 최고 K
        - 종합 추천 (신뢰도 포함)
    """
    try:
        # 데이터 로드
        if request.dataset_id:
            raw_data = fetch_dataset_from_db(request.dataset_id)
            df = pd.DataFrame(raw_data)
        elif request.data:
            df = pd.DataFrame(request.data)
        else:
            raise ValueError("data 또는 dataset_id가 필요합니다")
        
        if len(df) < 50:
            raise ValueError("군집 분석을 위해 최소 50개 이상의 데이터가 필요합니다")
        
        # 최적 군집 수 분석
        segmentor = CustomerSegmentation(df)
        result = segmentor.find_optimal_clusters(
            max_clusters=request.max_clusters,
            feature_cols=request.feature_cols
        )
        
        if "error" in result:
            raise ValueError(result["error"])
        
        result = convert_numpy_types(result)
        
        return {"success": True, **result}
    
    except Exception as e:
        return {"success": False, "error": str(e)}


# ========== 고급 ML/DL 알고리즘 엔드포인트 ==========

@app.post("/advanced/xgboost")
async def xgboost_analysis(request: DatasetAnalysisRequest):
    """
    XGBoost 기반 분류/회귀 분석
    
    params:
        - task: "classification" or "regression"
        - target_col: 타겟 컬럼명
        - feature_cols: 특성 컬럼 리스트 (optional)
        - n_estimators: 트리 개수 (default: 100)
        - max_depth: 최대 깊이 (default: 6)
        - learning_rate: 학습률 (default: 0.1)
    """
    try:
        raw_data = fetch_dataset_from_db(request.dataset_id, apply_mapping=False)
        df = pd.DataFrame(raw_data)
        
        if len(df) > 50000:
            raise ValueError("데이터셋이 너무 큽니다 (최대 50,000행)")
        
        if len(df) < 10:
            raise ValueError("데이터가 부족합니다 (최소 10행)")
        
        task = request.params.get("task", "classification")
        if task not in ["classification", "regression"]:
            raise ValueError("task는 'classification' 또는 'regression'이어야 합니다")
        
        target_col = request.params.get("target_col")
        if not target_col:
            raise ValueError("target_col parameter is required")
        if target_col not in df.columns:
            available_cols = list(df.columns)
            raise ValueError(f"타겟 컬럼 '{target_col}'을 찾을 수 없습니다. 사용 가능한 컬럼: {available_cols[:20]}")
        
        feature_cols = request.params.get("feature_cols", None)
        if isinstance(feature_cols, list) and len(feature_cols) == 0:
            feature_cols = None
        n_estimators = int(request.params.get("n_estimators", 100))
        max_depth = int(request.params.get("max_depth", 6))
        learning_rate = float(request.params.get("learning_rate", 0.1))
        
        # 분석 수행
        analyzer = XGBoostAnalyzer(task=task)
        result = analyzer.train_and_evaluate(
            df, target_col, feature_cols,
            n_estimators=min(n_estimators, 500),  # 최대 500 제한
            max_depth=min(max_depth, 15),  # 최대 깊이 제한
            learning_rate=learning_rate
        )
        
        if "error" in result:
            raise ValueError(result["error"])
        
        # numpy/pandas 타입을 Python 네이티브 타입으로 변환
        result = convert_numpy_types(result)
        
        return {"success": True, **result}
    
    except Exception as e:
        return {"success": False, "error": str(e)}


@app.post("/advanced/feature-importance")
async def feature_importance_analysis(request: DatasetAnalysisRequest):
    """
    Decision Tree 기반 변수 중요도 분석 (EDA용)
    
    params:
        - target_col: 타겟 컬럼명 (필수)
        - feature_cols: 분석할 특성 컬럼 리스트 (optional, 미지정 시 전체 사용)
        - max_depth: 트리 최대 깊이 (default: 5, EDA용으로 얕게)
    """
    try:
        if DecisionTreeEDA is None:
            raise ValueError("Decision Tree EDA 모듈이 설치되지 않았습니다")
        
        raw_data = fetch_dataset_from_db(request.dataset_id, apply_mapping=False)
        df = pd.DataFrame(raw_data)
        
        if len(df) > 50000:
            raise ValueError("데이터셋이 너무 큽니다 (최대 50,000행)")
        
        if len(df) < 20:
            raise ValueError("데이터가 부족합니다 (최소 20행)")
        
        target_col = request.params.get("target_col")
        if not target_col:
            raise ValueError("target_col 파라미터가 필요합니다")
        if target_col not in df.columns:
            raise ValueError(f"타겟 컬럼 '{target_col}'을 찾을 수 없습니다")
        
        feature_cols = request.params.get("feature_cols", None)
        if isinstance(feature_cols, list) and len(feature_cols) == 0:
            feature_cols = None
        max_depth = int(request.params.get("max_depth", 5))
        
        analyzer = DecisionTreeEDA(max_depth=min(max_depth, 10))
        result = analyzer.analyze(df, target_col, feature_cols)
        
        if not result.get("success", False):
            raise ValueError(result.get("error", "분석 중 오류가 발생했습니다"))
        
        result = convert_numpy_types(result)
        
        return result
    
    except Exception as e:
        return {"success": False, "error": str(e), "analysis_type": "decision_tree_eda"}


@app.post("/advanced/data-quality")
async def data_quality_analysis(request: DatasetAnalysisRequest):
    """
    데이터 품질 종합 분석 (EDA 확장)
    
    결측값 분석, 데이터 타입 검사, 이상값 탐지, 자동 정제 전략 추천
    
    params: (optional)
        - max_rows: 분석할 최대 행 수 (default: 50000)
    """
    try:
        from advanced_ml.data_quality_analyzer import DataQualityAnalyzer
        
        raw_data = fetch_dataset_from_db(request.dataset_id, apply_mapping=False)
        df = pd.DataFrame(raw_data)
        
        max_rows = int(request.params.get("max_rows", 50000))
        if len(df) > max_rows:
            df = df.sample(n=max_rows, random_state=42)
        
        analyzer = DataQualityAnalyzer()
        result = analyzer.analyze(df)
        
        if not result.get("success", False):
            raise ValueError(result.get("error", "분석 중 오류가 발생했습니다"))
        
        result = convert_numpy_types(result)
        
        return result
    
    except Exception as e:
        return {"success": False, "error": str(e), "analysis_type": "data_quality_report"}


@app.post("/advanced/schema-browser")
async def schema_browser_analysis(request: DatasetAnalysisRequest):
    """
    스키마 브라우저 - 컬럼별 상세 정보 및 통계
    
    Enterprise급 데이터셋 미리보기 기능:
    - 컬럼명, 타입, 샘플값 즉시 표시
    - 컬럼별 기초 통계 (숫자: min/max/mean, 범주: 상위값)
    - 데이터 미리보기 (상위 N행)
    
    params: (optional)
        - sample_size: 샘플값 개수 (default: 5)
        - preview_rows: 미리보기 행 수 (default: 10)
    """
    try:
        from advanced_ml.schema_browser import SchemaBrowser
        
        raw_data = fetch_dataset_from_db(request.dataset_id, apply_mapping=False)
        df = pd.DataFrame(raw_data)
        
        sample_size = int(request.params.get("sample_size", 5))
        
        browser = SchemaBrowser()
        result = browser.analyze_schema(df, sample_size)
        
        if not result.get("success", False):
            raise ValueError(result.get("error", "스키마 분석 중 오류가 발생했습니다"))
        
        result = convert_numpy_types(result)
        
        return result
    
    except Exception as e:
        return {"success": False, "error": str(e), "type": "schema_browser"}


@app.post("/advanced/arima")
async def arima_forecast(request: ForecastAnalysisRequest):
    """
    ARIMA/SARIMA 시계열 예측
    
    params:
        - value_col: 값 컬럼명
        - date_col: 날짜 컬럼명 (optional)
        - seasonal: 계절성 포함 여부 (default: False)
        - m: 계절 주기 (default: 12)
        - forecast_periods: 예측 기간 (default: 12)
    """
    try:
        raw_data = request.data if request.data is not None else fetch_dataset_from_db(request.dataset_id, apply_mapping=False)
        df = pd.DataFrame(raw_data)
        
        if len(df) > 10000:
            raise ValueError("시계열 데이터가 너무 큽니다 (최대 10,000행)")
        
        # 파라미터 추출 및 검증
        value_col = request.params.get("value_col")
        if not value_col:
            raise ValueError("value_col parameter is required")
        if value_col not in df.columns:
            raise ValueError(f"값 컬럼 '{value_col}'을 찾을 수 없습니다")
        
        date_col = request.params.get("date_col", None)
        seasonal = bool(request.params.get("seasonal", False))
        m = int(request.params.get("m", 12))
        forecast_periods = int(request.params.get("forecast_periods", 12))
        
        # 시계열 길이 검증
        series = df[value_col].dropna()
        if len(series) < 20:
            raise ValueError("시계열 데이터가 부족합니다 (최소 20개 필요)")
        
        # 계절성 모드 검증
        if seasonal:
            min_required = m * 2  # 최소 2주기 필요
            if len(series) < min_required:
                raise ValueError(f"계절성 분석을 위해 최소 {min_required}개 데이터 필요 (주기 m={m})")
        
        # 예측 기간 제한
        forecast_periods = min(forecast_periods, len(series) // 2)  # 최대 데이터의 절반
        
        # 분석 수행
        forecaster = TimeSeriesForecaster(seasonal=seasonal, m=m)
        result = forecaster.fit_and_forecast(
            df, value_col, date_col, forecast_periods
        )
        
        if "error" in result:
            raise ValueError(result["error"])
        
        # numpy/pandas 타입을 Python 네이티브 타입으로 변환
        result = convert_numpy_types(result)
        
        return {"success": True, **result}
    
    except Exception as e:
        return {"success": False, "error": str(e)}


@app.post("/advanced/prophet")
def prophet_forecast(request: ForecastAnalysisRequest):
    try:
        from prophet import Prophet

        data = request.data if request.data is not None else fetch_dataset_from_db(request.dataset_id, apply_mapping=False)
        frame = pd.DataFrame(data)
        value_col = request.params.get("value_col")
        date_col = request.params.get("date_col")
        if not value_col or not date_col or value_col == date_col or any(
            col not in frame.columns for col in (value_col, date_col)
        ):
            raise ValueError("Prophet 예측에는 서로 다른 날짜와 값 컬럼이 필요합니다.")
        if len(frame) > 10000:
            raise ValueError("시계열 데이터가 너무 큽니다 (최대 10,000행)")
        observations = pd.DataFrame({
            "ds": pd.to_datetime(frame[date_col].astype(str), errors="coerce", utc=True).dt.tz_convert(None),
            "y": pd.to_numeric(frame[value_col], errors="coerce").replace([np.inf, -np.inf], np.nan),
        }).dropna().sort_values("ds")
        if len(observations) < 20 or observations["ds"].duplicated().any():
            raise ValueError("Prophet 예측에는 중복되지 않은 유효 시점이 최소 20개 필요합니다.")
        frequency = pd.infer_freq(observations["ds"])
        if not frequency:
            raise ValueError("날짜 간격이 일정하지 않습니다. 먼저 일별 또는 월별로 집계해 주세요.")
        periods = int(request.params.get("forecast_periods", 12))
        if not 1 <= periods <= 60:
            raise ValueError("예측 기간은 1~60 사이여야 합니다.")
        periods = min(periods, len(observations) // 2)
        model = Prophet(stan_backend="CMDSTANPY")
        model.fit(observations)
        future = model.make_future_dataframe(periods=periods, freq=frequency, include_history=False)
        forecast = model.predict(future)
        return {"success": True, "forecast": [
            {
                "date": row.ds.isoformat(),
                "forecast": float(row.yhat),
                "lower_bound": float(row.yhat_lower),
                "upper_bound": float(row.yhat_upper),
            }
            for row in forecast.itertuples()
        ]}
    except Exception as error:
        return {"success": False, "error": str(error)}


@app.post("/advanced/anomaly-detection")
async def detect_anomalies(request: DatasetAnalysisRequest):
    """
    이상치 탐지
    
    params:
        - method: "iforest", "lof", "knn", "ocsvm" (default: "iforest")
        - contamination: 이상치 비율 (default: 0.1)
        - feature_cols: 분석할 컬럼 리스트 (optional)
        - timeseries: 시계열 모드 여부 (default: False)
        - value_col: 시계열 값 컬럼 (timeseries=True일 때 필수)
        - window_size: 이동 윈도우 크기 (default: 10)
        - threshold: Z-score 임계값 (default: 3.0)
    """
    try:
        raw_data = fetch_dataset_from_db(request.dataset_id, apply_mapping=False)
        df = pd.DataFrame(raw_data)
        
        if len(df) > 20000:
            raise ValueError("데이터셋이 너무 큽니다 (최대 20,000행)")
        
        if len(df) < 10:
            raise ValueError("데이터가 부족합니다 (최소 10행)")
        
        timeseries = bool(request.params.get("timeseries", False))
        
        if timeseries:
            # 시계열 이상치 탐지
            value_col = request.params.get("value_col")
            if not value_col:
                raise ValueError("value_col parameter is required for timeseries mode")
            if value_col not in df.columns:
                raise ValueError(f"값 컬럼 '{value_col}'을 찾을 수 없습니다")
            
            date_col = request.params.get("date_col", None)
            window_size = int(request.params.get("window_size", 10))
            threshold = float(request.params.get("threshold", 3.0))
            
            detector = AnomalyDetector()
            result = detector.detect_timeseries_anomalies(
                df, value_col, date_col, window_size, threshold
            )
        else:
            # 일반 이상치 탐지
            method = request.params.get("method", "iforest")
            valid_methods = ["iforest", "lof", "knn", "ocsvm"]
            if method not in valid_methods:
                raise ValueError(f"method는 {valid_methods} 중 하나여야 합니다")
            
            contamination = float(request.params.get("contamination", 0.1))
            if not (0.0 < contamination < 0.5):
                raise ValueError("contamination은 0.0과 0.5 사이여야 합니다")
            
            feature_cols = request.params.get("feature_cols", None)
            
            detector = AnomalyDetector(method=method, contamination=contamination)
            result = detector.detect_anomalies(df, feature_cols)
        
        if "error" in result:
            raise ValueError(result["error"])
        
        # numpy/pandas 타입을 Python 네이티브 타입으로 변환
        result = convert_numpy_types(result)
        
        return {"success": True, **result}
    
    except Exception as e:
        return {"success": False, "error": str(e)}


@app.post("/advanced/cnn-pattern")
async def cnn_pattern_analysis(request: DatasetAnalysisRequest):
    """
    CNN 기반 시계열 패턴 분석
    
    ⚠️ WARNING: CPU 환경에서 느릴 수 있습니다. GPU 환경 권장.
    
    params:
        - value_col: 값 컬럼명
        - target_col: 타겟 컬럼명 (optional, 없으면 auto-regression)
        - task: "classification" or "regression" (default: "classification")
        - sequence_length: 시퀀스 길이 (default: 10)
        - epochs: 학습 에폭 (default: 20, 최대 100)
        - batch_size: 배치 크기 (default: 32)
    """
    try:
        raw_data = fetch_dataset_from_db(request.dataset_id, apply_mapping=False)
        df = pd.DataFrame(raw_data)
        
        if len(df) > 5000:
            raise ValueError("CNN 학습을 위한 데이터가 너무 큽니다 (최대 5,000행). 데이터를 샘플링하세요.")
        
        if len(df) < 50:
            raise ValueError("데이터가 부족합니다 (최소 50행)")
        
        # 파라미터 추출 및 검증
        value_col = request.params.get("value_col")
        if not value_col:
            raise ValueError("value_col parameter is required")
        if value_col not in df.columns:
            raise ValueError(f"값 컬럼 '{value_col}'을 찾을 수 없습니다")
        
        target_col = request.params.get("target_col", None)
        if target_col and target_col not in df.columns:
            raise ValueError(f"타겟 컬럼 '{target_col}'을 찾을 수 없습니다")
        
        task = request.params.get("task", "classification")
        if task not in ["classification", "regression"]:
            raise ValueError("task는 'classification' 또는 'regression'이어야 합니다")
        
        sequence_length = int(request.params.get("sequence_length", 10))
        if not (5 <= sequence_length <= 100):
            raise ValueError("sequence_length는 5와 100 사이여야 합니다")
        
        epochs = int(request.params.get("epochs", 20))
        epochs = min(epochs, 100)  # 최대 100 에폭으로 제한
        
        batch_size = int(request.params.get("batch_size", 32))
        
        # 분석 수행
        analyzer = CNNPatternAnalyzer(task=task, sequence_length=sequence_length)
        result = analyzer.train_and_evaluate(
            df, value_col, target_col, epochs, batch_size
        )
        
        if "error" in result:
            raise ValueError(result["error"])
        
        # numpy/pandas/tensorflow 타입을 Python 네이티브 타입으로 변환
        result = convert_numpy_types(result)
        
        return {"success": True, **result}
    
    except Exception as e:
        return {"success": False, "error": str(e)}


@app.get("/advanced/algorithms")
async def list_advanced_algorithms():
    """사용 가능한 고급 알고리즘 목록"""
    return {
        "algorithms": [
            {
                "name": "XGBoost",
                "endpoint": "/advanced/xgboost",
                "description": "그래디언트 부스팅 기반 분류/회귀 분석",
                "tasks": ["classification", "regression"],
                "features": ["특성 중요도", "교차 검증", "고성능"]
            },
            {
                "name": "ARIMA/SARIMA",
                "endpoint": "/advanced/arima",
                "description": "시계열 데이터 예측 (계절성 지원)",
                "tasks": ["forecasting", "trend_analysis"],
                "features": ["정상성 검정", "자동 모델 선택", "신뢰구간"]
            },
            {
                "name": "Anomaly Detection",
                "endpoint": "/advanced/anomaly-detection",
                "description": "다양한 알고리즘 기반 이상치 탐지",
                "methods": ["iforest", "lof", "knn", "ocsvm"],
                "features": ["다중 알고리즘", "시계열 지원", "이상치 점수"]
            },
            {
                "name": "CNN Pattern Analysis",
                "endpoint": "/advanced/cnn-pattern",
                "description": "딥러닝 기반 시계열 패턴 분류/예측",
                "tasks": ["classification", "regression"],
                "features": ["1D CNN", "자동 특성 추출", "조기 종료"]
            },
            {
                "name": "ANOVA (Existing)",
                "endpoint": "/health_checkup/anova",
                "description": "분산분석 (연령대/부서별 질환 차이 검정)",
                "tasks": ["hypothesis_testing"],
                "features": ["이원분산분석", "Tukey HSD", "상호작용 효과"]
            },
            {
                "name": "DBSCAN (Existing)",
                "endpoint": "/customer/segmentation",
                "description": "밀도 기반 고객 세분화 클러스터링",
                "tasks": ["clustering"],
                "features": ["노이즈 탐지", "자동 클러스터 수", "밀도 기반"]
            }
        ]
    }


# ========== Korean NLP 엔드포인트 ==========

# 전역 Korean NLP 분석기 인스턴스 (lazy loading)
_nlp_analyzer: Optional[KoreanNLPAnalyzer] = None

def get_nlp_analyzer() -> KoreanNLPAnalyzer:
    """Korean NLP 분석기 인스턴스 반환 (lazy initialization)"""
    global _nlp_analyzer
    if _nlp_analyzer is None:
        _nlp_analyzer = KoreanNLPAnalyzer()
    return _nlp_analyzer


class NLPAnalysisRequest(BaseModel):
    """NLP 분석 요청"""
    text: str
    include_detailed: bool = False


class NLPBatchRequest(BaseModel):
    """배치 NLP 분석 요청"""
    texts: List[str]
    batch_size: int = 100


@app.post("/nlp/analyze")
async def analyze_korean_text(request: NLPAnalysisRequest):
    """
    한국어 텍스트 종합 분석
    
    - 형태소 분석
    - 품사 태깅
    - 개체명 인식 (NER)
    - 키워드 추출
    - 문장 구조 분석
    """
    try:
        analyzer = get_nlp_analyzer()
        
        if not analyzer.is_available():
            return {
                "success": False,
                "error": "spaCy 한국어 모델을 사용할 수 없습니다. ko_core_news_sm 모델을 설치해주세요."
            }
        
        result = analyzer.analyze_text(request.text, request.include_detailed)
        
        # numpy 타입 변환
        result = convert_numpy_types(result)
        
        return {"success": True, **result}
    
    except Exception as e:
        return {"success": False, "error": str(e)}


@app.post("/nlp/entities")
async def extract_entities(request: NLPAnalysisRequest):
    """
    개체명 추출 (NER)
    
    텍스트에서 인물명, 지명, 기관명 등의 개체명을 추출합니다.
    """
    try:
        analyzer = get_nlp_analyzer()
        
        if not analyzer.is_available():
            return {
                "success": False,
                "error": "spaCy 한국어 모델을 사용할 수 없습니다."
            }
        
        entities = analyzer.extract_entities(request.text)
        
        return {
            "success": True,
            "entity_count": len(entities),
            "entities": entities
        }
    
    except Exception as e:
        return {"success": False, "error": str(e)}


@app.post("/nlp/keywords")
async def extract_keywords(request: NLPAnalysisRequest):
    """
    키워드 추출
    
    텍스트에서 중요 키워드를 빈도 기반으로 추출합니다.
    """
    try:
        analyzer = get_nlp_analyzer()
        
        if not analyzer.is_available():
            return {
                "success": False,
                "error": "spaCy 한국어 모델을 사용할 수 없습니다."
            }
        
        top_n = request.include_detailed and 20 or 10
        keywords = analyzer.extract_keywords(request.text, top_n)
        
        return {
            "success": True,
            "keyword_count": len(keywords),
            "keywords": keywords
        }
    
    except Exception as e:
        return {"success": False, "error": str(e)}


@app.post("/nlp/pos-stats")
async def get_pos_statistics(request: NLPAnalysisRequest):
    """
    품사 통계 분석
    
    텍스트의 품사 분포와 통계를 분석합니다.
    """
    try:
        analyzer = get_nlp_analyzer()
        
        if not analyzer.is_available():
            return {
                "success": False,
                "error": "spaCy 한국어 모델을 사용할 수 없습니다."
            }
        
        stats = analyzer.get_pos_statistics(request.text)
        
        # numpy 타입 변환
        stats = convert_numpy_types(stats)
        
        return {"success": True, **stats}
    
    except Exception as e:
        return {"success": False, "error": str(e)}


@app.post("/nlp/sentences")
async def analyze_sentences(request: NLPAnalysisRequest):
    """
    문장별 분석
    
    텍스트를 문장 단위로 분리하고 각 문장을 분석합니다.
    """
    try:
        analyzer = get_nlp_analyzer()
        
        if not analyzer.is_available():
            return {
                "success": False,
                "error": "spaCy 한국어 모델을 사용할 수 없습니다."
            }
        
        sentences = analyzer.analyze_sentences(request.text)
        
        return {
            "success": True,
            "sentence_count": len(sentences),
            "sentences": sentences
        }
    
    except Exception as e:
        return {"success": False, "error": str(e)}


@app.post("/nlp/dependency")
async def get_dependency_tree(request: NLPAnalysisRequest):
    """
    의존 구문 분석
    
    텍스트의 의존 관계를 분석합니다.
    """
    try:
        analyzer = get_nlp_analyzer()
        
        if not analyzer.is_available():
            return {
                "success": False,
                "error": "spaCy 한국어 모델을 사용할 수 없습니다."
            }
        
        dependencies = analyzer.get_dependency_tree(request.text)
        
        return {
            "success": True,
            "token_count": len(dependencies),
            "dependencies": dependencies
        }
    
    except Exception as e:
        return {"success": False, "error": str(e)}


@app.post("/nlp/batch")
async def batch_analyze(request: NLPBatchRequest):
    """
    대량 텍스트 배치 분석
    
    여러 텍스트를 효율적으로 배치 처리합니다.
    """
    try:
        analyzer = get_nlp_analyzer()
        
        if not analyzer.is_available():
            return {
                "success": False,
                "error": "spaCy 한국어 모델을 사용할 수 없습니다."
            }
        
        # 배치 크기 제한
        if len(request.texts) > 1000:
            raise ValueError("배치 크기가 너무 큽니다 (최대 1,000개)")
        
        results = analyzer.batch_analyze(request.texts, request.batch_size)
        
        # numpy 타입 변환
        results = convert_numpy_types(results)
        
        return {
            "success": True,
            "processed_count": len(results),
            "results": results
        }
    
    except Exception as e:
        return {"success": False, "error": str(e)}


@app.get("/nlp/status")
async def nlp_status():
    """Korean NLP 서비스 상태 확인"""
    analyzer = get_nlp_analyzer()
    
    return {
        "available": analyzer.is_available(),
        "model": analyzer.model_name if analyzer.is_available() else None,
        "endpoints": [
            "/nlp/analyze",
            "/nlp/entities",
            "/nlp/keywords",
            "/nlp/pos-stats",
            "/nlp/sentences",
            "/nlp/dependency",
            "/nlp/batch"
        ],
        "features": [
            "형태소 분석",
            "품사 태깅 (POS)",
            "개체명 인식 (NER)",
            "키워드 추출",
            "문장 구조 분석",
            "의존 구문 분석",
            "배치 처리"
        ]
    }


# ========================================
# PostgreSQL 외부 테이블 연결 API
# ========================================

class PostgresConnectionRequest(BaseModel):
    """PostgreSQL 연결 요청"""
    connection_id: str
    host: str
    port: int = 5432
    database: str
    username: str
    password: str
    name: Optional[str] = None

class PostgresQueryRequest(BaseModel):
    """PostgreSQL 쿼리 요청"""
    connection_id: str
    table_name: str
    schema_name: str = 'public'
    columns: Optional[List[str]] = None
    limit: int = 100
    where_clause: Optional[str] = None

class PostgresImportRequest(BaseModel):
    """PostgreSQL 테이블 임포트 요청"""
    connection_id: str
    table_name: str
    schema_name: str = 'public'
    sample_size: int = 10000

@app.get("/external/postgres/status")
async def postgres_connector_status():
    """PostgreSQL 연결 기능 상태 확인"""
    try:
        from external_db.postgres_connector import postgres_connector
        
        status = postgres_connector.is_available()
        return {
            "success": True,
            **status
        }
    except Exception as e:
        return {"success": False, "available": False, "error": str(e)}

@app.post("/external/postgres/connect")
async def add_postgres_connection(request: PostgresConnectionRequest):
    """
    PostgreSQL 외부 연결 등록
    
    DuckDB의 postgres_scanner를 사용하여 외부 PostgreSQL에 연결합니다.
    """
    try:
        from external_db.postgres_connector import postgres_connector
        
        result = postgres_connector.add_connection(
            connection_id=request.connection_id,
            host=request.host,
            port=request.port,
            database=request.database,
            username=request.username,
            password=request.password,
            name=request.name
        )
        
        return {
            "success": True,
            "connection": result
        }
    except Exception as e:
        return {"success": False, "error": str(e)}

@app.get("/external/postgres/connections")
async def list_postgres_connections():
    """등록된 PostgreSQL 연결 목록 조회"""
    try:
        from external_db.postgres_connector import postgres_connector
        
        connections = postgres_connector.get_connections()
        return {
            "success": True,
            "connections": connections,
            "count": len(connections)
        }
    except Exception as e:
        return {"success": False, "error": str(e)}

@app.get("/external/postgres/{connection_id}/tables")
async def list_postgres_tables(connection_id: str, schema: str = 'public'):
    """PostgreSQL 테이블 목록 조회"""
    try:
        from external_db.postgres_connector import postgres_connector
        
        result = postgres_connector.list_tables(connection_id, schema)
        return result
    except Exception as e:
        return {"success": False, "error": str(e)}

@app.get("/external/postgres/{connection_id}/schema/{table_name}")
async def get_postgres_table_schema(connection_id: str, table_name: str, schema: str = 'public'):
    """PostgreSQL 테이블 스키마 조회"""
    try:
        from external_db.postgres_connector import postgres_connector
        
        result = postgres_connector.get_table_schema(connection_id, table_name, schema)
        return result
    except Exception as e:
        return {"success": False, "error": str(e)}

@app.post("/external/postgres/query")
async def query_postgres_table(request: PostgresQueryRequest):
    """PostgreSQL 테이블 쿼리"""
    try:
        from external_db.postgres_connector import postgres_connector
        
        result = postgres_connector.query_table(
            connection_id=request.connection_id,
            table_name=request.table_name,
            schema=request.schema_name,
            columns=request.columns,
            limit=request.limit,
            where_clause=request.where_clause
        )
        return result
    except Exception as e:
        return {"success": False, "error": str(e)}

@app.post("/external/postgres/import")
async def import_postgres_table(request: PostgresImportRequest):
    """PostgreSQL 테이블을 분석 데이터셋으로 임포트"""
    try:
        from external_db.postgres_connector import postgres_connector
        
        result = postgres_connector.import_to_analysis(
            connection_id=request.connection_id,
            table_name=request.table_name,
            schema=request.schema_name,
            sample_size=request.sample_size
        )
        return result
    except Exception as e:
        return {"success": False, "error": str(e)}

@app.delete("/external/postgres/{connection_id}")
async def remove_postgres_connection(connection_id: str):
    """PostgreSQL 연결 제거"""
    try:
        from external_db.postgres_connector import postgres_connector
        
        removed = postgres_connector.remove_connection(connection_id)
        return {
            "success": removed,
            "message": "연결이 제거되었습니다." if removed else "연결을 찾을 수 없습니다."
        }
    except Exception as e:
        return {"success": False, "error": str(e)}


# ========================================
# Survival Analysis / Time-to-Event Endpoints
# ========================================

class SurvivalAnalysisRequest(BaseModel):
    """Survival Analysis request model"""
    data: List[Dict[str, Any]]
    duration_col: str
    event_col: str
    covariate_cols: Optional[List[str]] = None
    group_col: Optional[str] = None
    confidence_interval: float = 0.95
    analysis_type: str = "kaplan_meier"  # kaplan_meier, cox, weibull, weibull_aft

class TimeToEventPredictionRequest(BaseModel):
    """Time-to-Event Prediction request"""
    data: List[Dict[str, Any]]
    customer_data: List[Dict[str, Any]]
    duration_col: str
    event_col: str
    covariate_cols: Optional[List[str]] = None
    time_points: List[float] = [30, 60, 90, 180, 365]

class CustomerTransitionRequest(BaseModel):
    """Customer Transition/Migration analysis request"""
    data: List[Dict[str, Any]]
    customer_col: str
    segment_col: str
    period_col: str
    from_period: Any
    to_period: Any

class HazardCalculationRequest(BaseModel):
    """Hazard function calculation request"""
    beta: float
    eta: float
    max_time: float = 365
    current_time: Optional[float] = None
    forecast_periods: List[int] = [7, 14, 30, 60, 90]

@app.post("/survival/kaplan-meier")
async def kaplan_meier_analysis(request: SurvivalAnalysisRequest):
    """
    Kaplan-Meier Survival Analysis
    Non-parametric estimation of survival function
    """
    if not SURVIVAL_ANALYSIS_AVAILABLE:
        raise HTTPException(status_code=503, detail="Survival analysis module not available")
    
    try:
        df = pd.DataFrame(request.data)
        
        if len(df) < 10:
            raise ValueError("Minimum 10 observations required for Kaplan-Meier analysis")
        
        analyzer = SurvivalAnalyzer(df)
        
        df['duration'] = pd.to_numeric(df[request.duration_col], errors='coerce')
        df['event'] = pd.to_numeric(df[request.event_col], errors='coerce').fillna(1).astype(int)
        analyzer.prepared_df = df
        
        result = analyzer.kaplan_meier_analysis(
            duration_col='duration',
            event_col='event',
            group_col=request.group_col,
            confidence_interval=request.confidence_interval
        )
        
        return {"success": True, **result}
    
    except Exception as e:
        return {"success": False, "error": str(e)}

@app.post("/survival/cox")
async def cox_proportional_hazards(request: SurvivalAnalysisRequest):
    """
    Cox Proportional Hazards Model
    Semi-parametric survival regression
    """
    if not SURVIVAL_ANALYSIS_AVAILABLE:
        raise HTTPException(status_code=503, detail="Survival analysis module not available")
    
    try:
        df = pd.DataFrame(request.data)
        
        if len(df) < 30:
            raise ValueError("Minimum 30 observations required for Cox PH model")
        
        analyzer = SurvivalAnalyzer(df)
        
        df['duration'] = pd.to_numeric(df[request.duration_col], errors='coerce')
        df['event'] = pd.to_numeric(df[request.event_col], errors='coerce').fillna(1).astype(int)
        analyzer.prepared_df = df
        
        result = analyzer.cox_proportional_hazards(
            duration_col='duration',
            event_col='event',
            covariate_cols=request.covariate_cols
        )
        
        return {"success": True, **result}
    
    except Exception as e:
        return {"success": False, "error": str(e)}

@app.post("/survival/weibull")
async def weibull_analysis(request: SurvivalAnalysisRequest):
    """
    Weibull Distribution Survival Analysis
    Parametric model with shape (beta) and scale (eta) parameters
    """
    if not SURVIVAL_ANALYSIS_AVAILABLE:
        raise HTTPException(status_code=503, detail="Survival analysis module not available")
    
    try:
        df = pd.DataFrame(request.data)
        
        if len(df) < 10:
            raise ValueError("Minimum 10 observations required for Weibull analysis")
        
        df['duration'] = pd.to_numeric(df[request.duration_col], errors='coerce')
        df['event'] = pd.to_numeric(df[request.event_col], errors='coerce').fillna(1).astype(int)
        
        model = WeibullTimeToEventModel(df)
        result = model.fit_weibull(
            duration_col='duration',
            event_col='event',
            confidence_interval=request.confidence_interval
        )
        
        return {"success": True, **result}
    
    except Exception as e:
        return {"success": False, "error": str(e)}

@app.post("/survival/weibull-aft")
async def weibull_aft_analysis(request: SurvivalAnalysisRequest):
    """
    Weibull Accelerated Failure Time Model
    Estimates how covariates accelerate/decelerate time to event
    """
    if not SURVIVAL_ANALYSIS_AVAILABLE:
        raise HTTPException(status_code=503, detail="Survival analysis module not available")
    
    try:
        df = pd.DataFrame(request.data)
        
        if len(df) < 50:
            raise ValueError("Minimum 50 observations required for Weibull AFT model")
        
        df['duration'] = pd.to_numeric(df[request.duration_col], errors='coerce')
        df['event'] = pd.to_numeric(df[request.event_col], errors='coerce').fillna(1).astype(int)
        
        model = WeibullTimeToEventModel(df)
        result = model.fit_weibull_aft(
            duration_col='duration',
            event_col='event',
            covariate_cols=request.covariate_cols
        )
        
        return {"success": True, **result}
    
    except Exception as e:
        return {"success": False, "error": str(e)}

@app.post("/survival/churn-risk")
async def churn_risk_scoring(request: SurvivalAnalysisRequest):
    """
    Customer Churn Risk Scoring
    Uses Cox PH model to score customers by churn risk
    """
    if not SURVIVAL_ANALYSIS_AVAILABLE:
        raise HTTPException(status_code=503, detail="Survival analysis module not available")
    
    try:
        df = pd.DataFrame(request.data)
        
        if len(df) < 30:
            raise ValueError("Minimum 30 observations required for churn risk scoring")
        
        analyzer = SurvivalAnalyzer(df)
        
        df['duration'] = pd.to_numeric(df[request.duration_col], errors='coerce')
        df['event'] = pd.to_numeric(df[request.event_col], errors='coerce').fillna(1).astype(int)
        analyzer.prepared_df = df
        
        result = analyzer.customer_churn_risk_score(
            duration_col='duration',
            event_col='event',
            covariate_cols=request.covariate_cols
        )
        
        return {"success": True, **result}
    
    except Exception as e:
        return {"success": False, "error": str(e)}

@app.post("/survival/predict")
async def predict_time_to_event(request: TimeToEventPredictionRequest):
    """
    Predict Time-to-Event for new customers
    Uses trained Weibull AFT model
    """
    if not SURVIVAL_ANALYSIS_AVAILABLE:
        raise HTTPException(status_code=503, detail="Survival analysis module not available")
    
    try:
        df = pd.DataFrame(request.data)
        customer_df = pd.DataFrame(request.customer_data)
        
        df['duration'] = pd.to_numeric(df[request.duration_col], errors='coerce')
        df['event'] = pd.to_numeric(df[request.event_col], errors='coerce').fillna(1).astype(int)
        
        model = WeibullTimeToEventModel(df)
        model.fit_weibull_aft(
            duration_col='duration',
            event_col='event',
            covariate_cols=request.covariate_cols
        )
        
        predictions = model.predict_time_to_event(customer_df)
        curves = model.customer_survival_curves(customer_df)
        
        return {
            "success": True,
            "predictions": predictions,
            "survival_curves": curves
        }
    
    except Exception as e:
        return {"success": False, "error": str(e)}

@app.post("/survival/next-purchase-probability")
async def next_purchase_probability(request: SurvivalAnalysisRequest):
    """
    Calculate probability of next purchase within time windows
    """
    if not SURVIVAL_ANALYSIS_AVAILABLE:
        raise HTTPException(status_code=503, detail="Survival analysis module not available")
    
    try:
        df = pd.DataFrame(request.data)
        
        df['duration'] = pd.to_numeric(df[request.duration_col], errors='coerce')
        df['event'] = pd.to_numeric(df[request.event_col], errors='coerce').fillna(1).astype(int)
        
        model = WeibullTimeToEventModel(df)
        model.fit_weibull(
            duration_col='duration',
            event_col='event'
        )
        
        result = model.next_purchase_probability(
            customer_data=df,
            time_windows=[(0, 30), (0, 60), (0, 90), (30, 60), (60, 90)]
        )
        
        return {"success": True, **result}
    
    except Exception as e:
        return {"success": False, "error": str(e)}

@app.post("/survival/hazard-curves")
async def calculate_hazard_curves(request: HazardCalculationRequest):
    """
    Calculate hazard and survival curves from Weibull parameters
    """
    if not SURVIVAL_ANALYSIS_AVAILABLE:
        raise HTTPException(status_code=503, detail="Survival analysis module not available")
    
    try:
        calculator = HazardFunctionCalculator(beta=request.beta, eta=request.eta)
        
        curves = calculator.generate_curves(max_time=request.max_time)
        
        risk_assessment = None
        if request.current_time is not None:
            risk_assessment = calculator.risk_assessment(
                current_time=request.current_time,
                forecast_periods=request.forecast_periods
            )
        
        return {
            "success": True,
            "type": "hazard_curves",
            "parameters": {
                "beta_shape": request.beta,
                "eta_scale": request.eta
            },
            "curves": curves,
            "risk_assessment": risk_assessment
        }
    
    except Exception as e:
        return {"success": False, "error": str(e)}

@app.post("/survival/customer-transition")
async def customer_transition_analysis(request: CustomerTransitionRequest):
    """
    Analyze customer segment transitions/migrations between periods
    """
    if not SURVIVAL_ANALYSIS_AVAILABLE:
        raise HTTPException(status_code=503, detail="Survival analysis module not available")
    
    try:
        df = pd.DataFrame(request.data)
        
        analyzer = CustomerTransitionAnalyzer(df)
        
        migration = analyzer.segment_migration_matrix(
            customer_col=request.customer_col,
            segment_col=request.segment_col,
            period_col=request.period_col,
            from_period=request.from_period,
            to_period=request.to_period
        )
        
        journey = analyzer.customer_journey_analysis(
            customer_col=request.customer_col,
            segment_col=request.segment_col,
            period_col=request.period_col
        )
        
        return {
            "success": True,
            "migration_analysis": migration,
            "journey_analysis": journey
        }
    
    except Exception as e:
        return {"success": False, "error": str(e)}

@app.get("/survival/status")
async def survival_analysis_status():
    """Check survival analysis module status"""
    return {
        "available": SURVIVAL_ANALYSIS_AVAILABLE,
        "endpoints": [
            {"name": "Kaplan-Meier", "endpoint": "/survival/kaplan-meier", "description": "Non-parametric survival estimation"},
            {"name": "Cox Proportional Hazards", "endpoint": "/survival/cox", "description": "Semi-parametric survival regression"},
            {"name": "Weibull Analysis", "endpoint": "/survival/weibull", "description": "Parametric Weibull distribution fitting"},
            {"name": "Weibull AFT", "endpoint": "/survival/weibull-aft", "description": "Accelerated Failure Time model"},
            {"name": "Churn Risk Scoring", "endpoint": "/survival/churn-risk", "description": "Customer churn risk calculation"},
            {"name": "Time-to-Event Prediction", "endpoint": "/survival/predict", "description": "Predict time to next event"},
            {"name": "Next Purchase Probability", "endpoint": "/survival/next-purchase-probability", "description": "Purchase probability within time windows"},
            {"name": "Hazard Curves", "endpoint": "/survival/hazard-curves", "description": "Calculate hazard/survival curves"},
            {"name": "Customer Transition", "endpoint": "/survival/customer-transition", "description": "Segment migration analysis"}
        ]
    }


# ============================================================
# T003: MLflow 모델 아티팩트 저장소
# ============================================================

MLFLOW_TRACKING_URI = os.environ.get("MLFLOW_TRACKING_URI", "./mlruns")
MLFLOW_EXPERIMENT_NAME = "bigdata-platform"
MLFLOW_AVAILABLE = False

try:
    import mlflow
    import mlflow.sklearn
    mlflow.set_tracking_uri(MLFLOW_TRACKING_URI)
    mlflow.set_experiment(MLFLOW_EXPERIMENT_NAME)
    MLFLOW_AVAILABLE = True
    print("[MLflow] 초기화 완료 →", MLFLOW_TRACKING_URI)
except ImportError:
    print("[MLflow] 패키지 미설치 — pip install mlflow")
except Exception as e:
    print(f"[MLflow] 초기화 실패: {e}")

# T003 지원 모델 유형
SUPPORTED_TRAIN_MODELS = {
    "xgboost": "XGBoost Regressor/Classifier",
    "random_forest": "Random Forest",
    "logistic": "Logistic Regression",
    "linear": "Linear Regression",
    "ridge": "Ridge Regression",
}


class TrainRequest(BaseModel):
    model_type: str = "xgboost"
    base_model: Optional[str] = None
    output_name: Optional[str] = None
    target_column: Optional[str] = None
    feature_columns: Optional[List[str]] = None
    dataset_id: Optional[str] = None
    epochs: int = 3
    batch_size: int = 4
    learning_rate: float = 0.001
    lora_rank: int = 8
    lora_alpha: int = 16
    enable_mlflow: bool = True
    enable_optuna: bool = False
    n_trials: int = 20
    data: Optional[List[Dict[str, Any]]] = None
    training_file: Optional[str] = None


class TrainResponse(BaseModel):
    success: bool
    mlflow_run_id: Optional[str] = None
    best_params: Optional[Dict[str, Any]] = None
    metrics: Optional[Dict[str, float]] = None
    model_uri: Optional[str] = None
    message: str


@app.post("/advanced/train", response_model=TrainResponse)
async def train_model(req: TrainRequest):
    """
    T003: MLflow 실험 추적 + 모델 아티팩트 저장
    T004: Optuna 하이퍼파라미터 자동 최적화 (enable_optuna=True)
    """
    if not MLFLOW_AVAILABLE:
        return TrainResponse(
            success=False,
            message="MLflow 미설치: pip install mlflow"
        )

    model_type = req.model_type.lower()
    run_id = None
    best_params: Dict[str, Any] = {}
    metrics: Dict[str, float] = {}
    model_uri: Optional[str] = None

    try:
        # 데이터 준비 (데모: 합성 데이터)
        if req.data:
            df = pd.DataFrame(req.data)
            target_col = req.target_column or df.columns[-1]
            feat_cols = req.feature_columns or [c for c in df.columns if c != target_col]
            X = df[feat_cols].select_dtypes(include=[np.number]).values
            y = df[target_col].values
        else:
            rng = np.random.default_rng(42)
            X = rng.standard_normal((200, 5))
            y = X[:, 0] * 2.5 + rng.standard_normal(200) * 0.3

        from sklearn.model_selection import train_test_split, cross_val_score
        from sklearn.metrics import mean_squared_error, r2_score
        from sklearn.preprocessing import StandardScaler

        X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)
        scaler = StandardScaler()
        X_train_s = scaler.fit_transform(X_train)
        X_test_s = scaler.transform(X_test)

        # T004 Optuna 하이퍼파라미터 탐색
        if req.enable_optuna and OPTUNA_AVAILABLE:
            import optuna

            def objective(trial: "optuna.Trial") -> float:
                if model_type in ("xgboost", "xgb"):
                    try:
                        import xgboost as xgb
                        params = {
                            "n_estimators": trial.suggest_int("n_estimators", 50, 300),
                            "max_depth": trial.suggest_int("max_depth", 3, 10),
                            "learning_rate": trial.suggest_float("learning_rate", 1e-4, 0.3, log=True),
                            "subsample": trial.suggest_float("subsample", 0.6, 1.0),
                        }
                        model = xgb.XGBRegressor(**params, random_state=42, verbosity=0)
                    except ImportError:
                        from sklearn.ensemble import GradientBoostingRegressor
                        params = {
                            "n_estimators": trial.suggest_int("n_estimators", 50, 200),
                            "max_depth": trial.suggest_int("max_depth", 2, 8),
                            "learning_rate": trial.suggest_float("learning_rate", 1e-4, 0.3, log=True),
                        }
                        model = GradientBoostingRegressor(**params, random_state=42)
                elif model_type in ("random_forest", "rf"):
                    from sklearn.ensemble import RandomForestRegressor
                    params = {
                        "n_estimators": trial.suggest_int("n_estimators", 50, 300),
                        "max_depth": trial.suggest_int("max_depth", 3, 15),
                        "min_samples_leaf": trial.suggest_int("min_samples_leaf", 1, 10),
                    }
                    model = RandomForestRegressor(**params, random_state=42)
                elif model_type in ("lightgbm", "lgbm"):
                    try:
                        import lightgbm as lgb
                        params = {
                            "n_estimators": trial.suggest_int("n_estimators", 50, 300),
                            "num_leaves": trial.suggest_int("num_leaves", 20, 150),
                            "learning_rate": trial.suggest_float("learning_rate", 1e-4, 0.3, log=True),
                        }
                        model = lgb.LGBMRegressor(**params, random_state=42, verbose=-1)
                    except ImportError:
                        from sklearn.ensemble import RandomForestRegressor
                        model = RandomForestRegressor(random_state=42)
                        params = {}
                else:
                    from sklearn.linear_model import Ridge
                    params = {"alpha": trial.suggest_float("alpha", 1e-4, 10.0, log=True)}
                    model = Ridge(**params)

                scores = cross_val_score(model, X_train_s, y_train, cv=3, scoring="neg_mean_squared_error")
                return float(np.mean(scores))

            study = optuna.create_study(direction="maximize", sampler=optuna.samplers.TPESampler(seed=42))
            optuna.logging.set_verbosity(optuna.logging.WARNING)
            study.optimize(objective, n_trials=req.n_trials, show_progress_bar=False)
            best_params = study.best_params
        else:
            # 기본 하이퍼파라미터
            best_params = {
                "n_estimators": 100,
                "max_depth": 5,
                "learning_rate": req.learning_rate,
            }

        # 최종 모델 학습
        try:
            import xgboost as xgb
            final_model = xgb.XGBRegressor(**best_params, random_state=42, verbosity=0)
        except ImportError:
            from sklearn.ensemble import GradientBoostingRegressor
            filtered = {k: v for k, v in best_params.items() if k in ("n_estimators", "max_depth", "learning_rate")}
            final_model = GradientBoostingRegressor(**filtered, random_state=42)

        final_model.fit(X_train_s, y_train)
        y_pred = final_model.predict(X_test_s)

        mse = float(mean_squared_error(y_test, y_pred))
        r2 = float(r2_score(y_test, y_pred))
        rmse = float(np.sqrt(mse))
        metrics = {"mse": mse, "rmse": rmse, "r2": r2}

        # T003: MLflow 실험 기록
        with mlflow.start_run(run_name=req.output_name or f"train-{req.model_type}") as run:
            run_id = run.info.run_id
            mlflow.log_params(best_params)
            mlflow.log_param("model_type", model_type)
            mlflow.log_param("epochs", req.epochs)
            mlflow.log_metrics(metrics)
            mlflow.sklearn.log_model(final_model, "model")
            model_uri = f"runs:/{run_id}/model"

        return TrainResponse(
            success=True,
            mlflow_run_id=run_id,
            best_params=best_params,
            metrics=metrics,
            model_uri=model_uri,
            message=f"학습 완료: {req.model_type} | R²={r2:.4f} | RMSE={rmse:.4f}"
        )

    except Exception as e:
        return TrainResponse(success=False, message=f"학습 실패: {str(e)}")


@app.get("/advanced/mlflow/runs")
async def list_mlflow_runs(limit: int = 20):
    """MLflow 실험 실행 목록 조회 (T003)"""
    if not MLFLOW_AVAILABLE:
        return {"available": False, "runs": []}
    try:
        client = mlflow.tracking.MlflowClient()
        experiment = client.get_experiment_by_name(MLFLOW_EXPERIMENT_NAME)
        if not experiment:
            return {"available": True, "runs": [], "experiment_id": None}
        runs = client.search_runs(
            experiment_ids=[experiment.experiment_id],
            max_results=limit,
            order_by=["start_time DESC"],
        )
        return {
            "available": True,
            "experiment_id": experiment.experiment_id,
            "runs": [
                {
                    "run_id": r.info.run_id,
                    "status": r.info.status,
                    "start_time": r.info.start_time,
                    "params": r.data.params,
                    "metrics": r.data.metrics,
                }
                for r in runs
            ],
        }
    except Exception as e:
        return {"available": False, "error": str(e), "runs": []}


@app.get("/advanced/mlflow/model/{run_id}")
async def get_mlflow_model_info(run_id: str):
    """MLflow run에서 모델 정보 조회 (T003)"""
    if not MLFLOW_AVAILABLE:
        raise HTTPException(status_code=503, detail="MLflow 미설치")
    try:
        client = mlflow.tracking.MlflowClient()
        run = client.get_run(run_id)
        artifacts = client.list_artifacts(run_id)
        return {
            "run_id": run_id,
            "status": run.info.status,
            "params": run.data.params,
            "metrics": run.data.metrics,
            "model_uri": f"runs:/{run_id}/model",
            "artifacts": [a.path for a in artifacts],
        }
    except Exception as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.get("/advanced/mlflow/status")
async def mlflow_status():
    """MLflow 서비스 상태 확인 (T003)"""
    return {
        "available": MLFLOW_AVAILABLE,
        "tracking_uri": MLFLOW_TRACKING_URI,
        "experiment": MLFLOW_EXPERIMENT_NAME,
        "endpoints": [
            {"name": "모델 학습 + MLflow 기록", "method": "POST", "endpoint": "/advanced/train"},
            {"name": "실험 실행 목록", "method": "GET", "endpoint": "/advanced/mlflow/runs"},
            {"name": "모델 정보 조회", "method": "GET", "endpoint": "/advanced/mlflow/model/{run_id}"},
        ],
    }


# ============================================================
# T004: Optuna 하이퍼파라미터 자동 튜닝 (독립 엔드포인트)
# ============================================================

OPTUNA_AVAILABLE = False
try:
    import optuna  # noqa: F401
    OPTUNA_AVAILABLE = True
    print("[Optuna] 초기화 완료")
except ImportError:
    print("[Optuna] 패키지 미설치 — pip install optuna")


class OptunaRequest(BaseModel):
    model_type: str = "xgboost"  # "xgboost" | "random_forest" | "lightgbm" | "ridge"
    data: Optional[List[Dict[str, Any]]] = None
    target_column: Optional[str] = None
    feature_columns: Optional[List[str]] = None
    n_trials: int = 30
    timeout_seconds: Optional[int] = 60
    direction: str = "maximize"  # "maximize" or "minimize"
    metric: str = "r2"  # "r2" | "mse" | "rmse"
    cv_folds: int = 3


class OptunaResponse(BaseModel):
    success: bool
    best_params: Dict[str, Any] = {}
    best_score: float = 0.0
    n_trials_completed: int = 0
    study_name: str = ""
    all_trials: Optional[List[Dict[str, Any]]] = None
    message: str = ""


@app.post("/advanced/automl", response_model=OptunaResponse)
async def automl_with_optuna(req: OptunaRequest):
    """
    T004: Optuna 기반 AutoML — 최적 하이퍼파라미터 자동 탐색
    n_trials 파라미터로 탐색 횟수 조정 (기본 30회)
    """
    if not OPTUNA_AVAILABLE:
        return OptunaResponse(
            success=False,
            message="Optuna 미설치: pip install optuna"
        )

    import optuna

    try:
        # 데이터 준비
        if req.data:
            df = pd.DataFrame(req.data)
            target_col = req.target_column or df.columns[-1]
            feat_cols = req.feature_columns or [c for c in df.columns if c != target_col]
            X = df[feat_cols].select_dtypes(include=[np.number]).fillna(0).values
            y = df[target_col].values
        else:
            rng = np.random.default_rng(42)
            X = rng.standard_normal((300, 5))
            y = X[:, 0] * 2.0 + X[:, 2] * 0.5 + rng.standard_normal(300) * 0.2

        from sklearn.preprocessing import StandardScaler
        from sklearn.model_selection import cross_val_score

        scaler = StandardScaler()
        X_scaled = scaler.fit_transform(X)
        scoring = "r2" if req.metric == "r2" else "neg_mean_squared_error"

        model_type = req.model_type.lower()

        def objective(trial: optuna.Trial) -> float:
            if model_type in ("xgboost", "xgb"):
                try:
                    import xgboost as xgb
                    params = {
                        "n_estimators": trial.suggest_int("n_estimators", 50, 500),
                        "max_depth": trial.suggest_int("max_depth", 2, 12),
                        "learning_rate": trial.suggest_float("learning_rate", 1e-4, 0.5, log=True),
                        "subsample": trial.suggest_float("subsample", 0.5, 1.0),
                        "colsample_bytree": trial.suggest_float("colsample_bytree", 0.5, 1.0),
                        "min_child_weight": trial.suggest_int("min_child_weight", 1, 10),
                        "reg_alpha": trial.suggest_float("reg_alpha", 1e-8, 1.0, log=True),
                        "reg_lambda": trial.suggest_float("reg_lambda", 1e-8, 1.0, log=True),
                    }
                    model = xgb.XGBRegressor(**params, random_state=42, verbosity=0, n_jobs=1)
                except ImportError:
                    from sklearn.ensemble import GradientBoostingRegressor
                    params = {
                        "n_estimators": trial.suggest_int("n_estimators", 50, 300),
                        "max_depth": trial.suggest_int("max_depth", 2, 8),
                        "learning_rate": trial.suggest_float("learning_rate", 1e-4, 0.3, log=True),
                        "min_samples_leaf": trial.suggest_int("min_samples_leaf", 1, 10),
                    }
                    model = GradientBoostingRegressor(**params, random_state=42)

            elif model_type in ("random_forest", "rf"):
                from sklearn.ensemble import RandomForestRegressor
                params = {
                    "n_estimators": trial.suggest_int("n_estimators", 50, 500),
                    "max_depth": trial.suggest_int("max_depth", 2, 20),
                    "min_samples_split": trial.suggest_int("min_samples_split", 2, 10),
                    "min_samples_leaf": trial.suggest_int("min_samples_leaf", 1, 10),
                    "max_features": trial.suggest_categorical("max_features", ["sqrt", "log2"]),
                }
                model = RandomForestRegressor(**params, random_state=42, n_jobs=1)

            elif model_type in ("lightgbm", "lgbm"):
                try:
                    import lightgbm as lgb
                    params = {
                        "n_estimators": trial.suggest_int("n_estimators", 50, 500),
                        "num_leaves": trial.suggest_int("num_leaves", 10, 200),
                        "learning_rate": trial.suggest_float("learning_rate", 1e-4, 0.3, log=True),
                        "min_child_samples": trial.suggest_int("min_child_samples", 5, 50),
                        "reg_alpha": trial.suggest_float("reg_alpha", 1e-8, 1.0, log=True),
                        "reg_lambda": trial.suggest_float("reg_lambda", 1e-8, 1.0, log=True),
                    }
                    model = lgb.LGBMRegressor(**params, random_state=42, verbose=-1)
                except ImportError:
                    from sklearn.ensemble import RandomForestRegressor
                    model = RandomForestRegressor(n_estimators=100, random_state=42)
                    params = {}

            elif model_type in ("ridge",):
                from sklearn.linear_model import Ridge
                params = {
                    "alpha": trial.suggest_float("alpha", 1e-6, 100.0, log=True),
                }
                model = Ridge(**params)

            else:
                from sklearn.linear_model import ElasticNet
                params = {
                    "alpha": trial.suggest_float("alpha", 1e-6, 10.0, log=True),
                    "l1_ratio": trial.suggest_float("l1_ratio", 0.0, 1.0),
                }
                model = ElasticNet(**params, random_state=42, max_iter=5000)

            try:
                cv_scores = cross_val_score(
                    model, X_scaled, y,
                    cv=req.cv_folds,
                    scoring=scoring,
                    n_jobs=1,
                )
                return float(np.mean(cv_scores))
            except Exception:
                return -1e6 if req.direction == "maximize" else 1e6

        study_name = f"automl-{model_type}-{int(pd.Timestamp.now().timestamp())}"
        direction = optuna.study.StudyDirection.MAXIMIZE if req.direction == "maximize" else optuna.study.StudyDirection.MINIMIZE
        study = optuna.create_study(
            study_name=study_name,
            direction=req.direction,
            sampler=optuna.samplers.TPESampler(seed=42),
        )
        optuna.logging.set_verbosity(optuna.logging.WARNING)
        study.optimize(
            objective,
            n_trials=req.n_trials,
            timeout=req.timeout_seconds,
            show_progress_bar=False,
        )

        all_trials = [
            {
                "trial_number": t.number,
                "value": t.value,
                "params": t.params,
                "state": str(t.state),
            }
            for t in study.trials
        ]

        return OptunaResponse(
            success=True,
            best_params=study.best_params,
            best_score=float(study.best_value),
            n_trials_completed=len(study.trials),
            study_name=study_name,
            all_trials=all_trials,
            message=f"Optuna 탐색 완료: {len(study.trials)}회 시도, 최적 점수={study.best_value:.4f}"
        )

    except Exception as e:
        return OptunaResponse(success=False, message=f"Optuna 탐색 실패: {str(e)}")


@app.get("/advanced/automl/status")
async def automl_status():
    """Optuna AutoML 서비스 상태 (T004)"""
    return {
        "optuna_available": OPTUNA_AVAILABLE,
        "mlflow_available": MLFLOW_AVAILABLE,
        "supported_models": list(SUPPORTED_TRAIN_MODELS.keys()),
        "endpoints": [
            {
                "name": "AutoML 하이퍼파라미터 탐색",
                "method": "POST",
                "endpoint": "/advanced/automl",
                "params": {"model_type": "xgboost|rf|lightgbm|ridge", "n_trials": 30, "data": "..."},
            },
            {
                "name": "MLflow 모델 학습",
                "method": "POST",
                "endpoint": "/advanced/train",
                "params": {"enable_optuna": True, "enable_mlflow": True},
            },
        ],
    }


# ============================================================
# T004: STL 시계열 분해 엔드포인트
# trend + seasonal + residual 컴포넌트 반환
# ============================================================

class TSDecomposeRequest(BaseModel):
    dataset_id: Optional[str] = None
    date_col: str
    value_col: str
    period: Optional[int] = None        # 계절 주기 (None=자동 추정)
    robust: bool = True                  # 이상치에 강건한 STL 사용
    data: Optional[List[Dict[str, Any]]] = None  # 직접 데이터 전달 (dataset_id 대안)


@app.post("/advanced/ts-decompose")
async def timeseries_decompose(request: TSDecomposeRequest):
    """
    STL(Seasonal-Trend decomposition using LOESS) 분해
    시계열 데이터를 trend, seasonal, residual 세 컴포넌트로 분리합니다.

    반환:
      - dates: 날짜 배열
      - original: 원본 값
      - trend: 추세 컴포넌트
      - seasonal: 계절성 컴포넌트
      - residual: 잔차 컴포넌트
      - period: 사용된 계절 주기
      - summary: 각 컴포넌트의 기초 통계
    """
    try:
        from statsmodels.tsa.seasonal import STL

        # ── 데이터 로드 ──────────────────────────────────────────
        if request.data:
            df = pd.DataFrame(request.data)
        elif request.dataset_id:
            conn = get_db_connection()
            try:
                with conn.cursor(cursor_factory=RealDictCursor) as cur:
                    cur.execute(
                        "SELECT data, columns FROM analysis_datasets WHERE id = %s",
                        (request.dataset_id,)
                    )
                    row = cur.fetchone()
            finally:
                conn.close()

            if not row:
                raise HTTPException(status_code=404, detail="데이터셋을 찾을 수 없습니다")

            raw_data = row["data"]
            columns  = row["columns"]
            # DuckDB 백업 데이터셋은 PostgreSQL data 컬럼이 빈 배열([])임
            # 이 경우 호출 측에서 data 파라미터로 직접 전달해야 함
            if not raw_data or len(raw_data) == 0:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        "데이터셋이 비어있습니다. DuckDB 기반 데이터셋의 경우 "
                        "'data' 필드에 행 데이터를 직접 전달하세요."
                    )
                )
            df = pd.DataFrame(raw_data, columns=columns) if isinstance(raw_data[0], list) else pd.DataFrame(raw_data)
        else:
            raise HTTPException(status_code=400, detail="dataset_id 또는 data 필드가 필요합니다")

        if request.date_col not in df.columns:
            raise HTTPException(status_code=400, detail=f"날짜 컬럼 '{request.date_col}'이 없습니다")
        if request.value_col not in df.columns:
            raise HTTPException(status_code=400, detail=f"수치 컬럼 '{request.value_col}'이 없습니다")

        # ── 전처리 ───────────────────────────────────────────────
        df = df[[request.date_col, request.value_col]].copy()
        df[request.date_col] = pd.to_datetime(df[request.date_col], errors='coerce')
        df = df.dropna(subset=[request.date_col])
        df = df.sort_values(request.date_col).reset_index(drop=True)
        df[request.value_col] = pd.to_numeric(df[request.value_col], errors='coerce')
        df = df.dropna(subset=[request.value_col])

        n = len(df)
        if n < 10:
            raise HTTPException(status_code=400, detail=f"데이터가 너무 적습니다 (최소 10행, 현재 {n}행)")

        # ── 계절 주기 자동 추정 ─────────────────────────────────
        if request.period is not None:
            period = request.period
        else:
            # 날짜 간격으로 주기 추정
            if n >= 2:
                deltas = (df[request.date_col].diff().dropna().dt.days)
                median_delta = float(deltas.median()) if len(deltas) > 0 else 1.0
                if median_delta <= 1:       period = 7    # 일별 → 주간 계절성
                elif median_delta <= 3:     period = 7
                elif median_delta <= 7:     period = 4    # 주별 → 월간
                elif median_delta <= 15:    period = 24   # 격주
                elif median_delta <= 35:    period = 12   # 월별 → 연간
                elif median_delta <= 95:    period = 4    # 분기별
                else:                       period = 4
            else:
                period = 7

        # STL 최소 요건: 데이터 길이 >= 2 × period + 1
        if n < 2 * period + 1:
            # 주기를 줄여 재시도
            period = max(2, n // 4)

        # ── STL 분해 ─────────────────────────────────────────────
        series = df[request.value_col].values.astype(float)
        stl = STL(series, period=period, robust=request.robust)
        result = stl.fit()

        trend    = result.trend.tolist()
        seasonal = result.seasonal.tolist()
        residual = result.resid.tolist()
        original = series.tolist()
        dates    = df[request.date_col].dt.strftime('%Y-%m-%d').tolist()

        # ── 컴포넌트별 통계 ──────────────────────────────────────
        def comp_stats(arr):
            a = np.array(arr)
            return {
                "mean":  float(np.nanmean(a)),
                "std":   float(np.nanstd(a)),
                "min":   float(np.nanmin(a)),
                "max":   float(np.nanmax(a)),
                "range": float(np.nanmax(a) - np.nanmin(a)),
            }

        # 계절성 강도 = 1 - Var(Residual) / Var(Seasonal + Residual)
        seasonal_arr  = np.array(seasonal)
        residual_arr  = np.array(residual)
        var_resid     = float(np.var(residual_arr)) if np.var(residual_arr) > 0 else 1e-9
        var_seas_resid = float(np.var(seasonal_arr + residual_arr)) if np.var(seasonal_arr + residual_arr) > 0 else 1e-9
        seasonal_strength = max(0.0, 1.0 - var_resid / var_seas_resid)

        trend_arr    = np.array(trend)
        var_trend_resid = float(np.var(trend_arr + residual_arr)) if np.var(trend_arr + residual_arr) > 0 else 1e-9
        trend_strength = max(0.0, 1.0 - var_resid / var_trend_resid)

        return {
            "success": True,
            "period": period,
            "n": n,
            "dates": dates,
            "original": original,
            "trend": trend,
            "seasonal": seasonal,
            "residual": residual,
            "summary": {
                "original":  comp_stats(original),
                "trend":     comp_stats(trend),
                "seasonal":  comp_stats(seasonal),
                "residual":  comp_stats(residual),
                "seasonal_strength": round(seasonal_strength, 4),
                "trend_strength":    round(trend_strength, 4),
            },
            "interpretation": {
                "seasonal_strength_label": (
                    "강함" if seasonal_strength > 0.6 else
                    "중간" if seasonal_strength > 0.3 else "약함"
                ),
                "trend_strength_label": (
                    "강함" if trend_strength > 0.6 else
                    "중간" if trend_strength > 0.3 else "약함"
                ),
            },
        }

    except HTTPException:
        raise
    except ImportError:
        raise HTTPException(status_code=501, detail="statsmodels 미설치 — pip install statsmodels")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"STL 분해 실패: {str(e)}")


class ArimaForecastRequest(BaseModel):
    data: List[Dict[str, Any]]
    params: Dict[str, Any] = {}


@app.post("/advanced/arima-forecast")
async def arima_forecast_direct(request: ArimaForecastRequest):
    """
    ARIMA/SARIMA 미래값 예측 (data 직접 전달)
    STL 분해와 달리 raw data list + params 를 받아서 처리합니다.

    params:
        - date_col: 날짜 컬럼명
        - value_col: 값 컬럼명
        - forecast_periods: 예측 기간 수 (default: 12)
        - seasonal: 계절성 여부 (default: False)
    """
    try:
        from advanced_ml.timeseries_forecast import TimeSeriesForecaster

        df = pd.DataFrame(request.data)
        if df.empty:
            raise HTTPException(status_code=400, detail="데이터가 비어있습니다")

        date_col = request.params.get("date_col")
        value_col = request.params.get("value_col")
        if not value_col:
            raise HTTPException(status_code=400, detail="value_col 파라미터가 필요합니다")
        if value_col not in df.columns:
            raise HTTPException(status_code=400, detail=f"컬럼 '{value_col}'을 찾을 수 없습니다")

        forecast_periods = int(request.params.get("forecast_periods", 12))
        seasonal = bool(request.params.get("seasonal", False))

        # 날짜 인덱스 준비
        if date_col and date_col in df.columns:
            df[date_col] = pd.to_datetime(df[date_col], errors="coerce")
            df = df.sort_values(date_col).reset_index(drop=True)
            date_labels = df[date_col].dt.strftime("%Y-%m-%d").tolist()
        else:
            date_labels = [str(i) for i in range(len(df))]
            date_col = None

        series = pd.to_numeric(df[value_col], errors="coerce").dropna()
        if len(series) < 20:
            raise HTTPException(status_code=400, detail=f"데이터가 부족합니다 (최소 20개, 현재 {len(series)}개)")

        # 예측 기간 제한
        forecast_periods = min(forecast_periods, len(series) // 2)

        forecaster = TimeSeriesForecaster(seasonal=seasonal, m=12)
        raw_result = forecaster.fit_and_forecast(df, value_col, date_col, forecast_periods)

        if "error" in raw_result:
            raise HTTPException(status_code=500, detail=raw_result["error"])

        # 날짜 레이블로 historical 재구성
        historical = []
        for i, v in enumerate(series.values[:len(date_labels)]):
            historical.append({"date": date_labels[i] if i < len(date_labels) else str(i), "value": float(v)})

        # 미래 날짜 생성
        if date_col and len(df[date_col].dropna()) > 1:
            last_date = df[date_col].dropna().max()
            try:
                # 평균 간격 계산
                sorted_dates = df[date_col].dropna().sort_values()
                avg_delta = (sorted_dates.iloc[-1] - sorted_dates.iloc[0]) / (len(sorted_dates) - 1)
                future_dates = [last_date + avg_delta * (i + 1) for i in range(forecast_periods)]
                future_labels = [d.strftime("%Y-%m-%d") for d in future_dates]
            except Exception:
                future_labels = [f"+{i+1}" for i in range(forecast_periods)]
        else:
            future_labels = [f"+{i+1}" for i in range(forecast_periods)]

        forecast_out = []
        confidence_out = []
        for i, fc in enumerate(raw_result.get("forecast", [])):
            forecast_out.append({"date": future_labels[i] if i < len(future_labels) else f"+{i+1}", "value": fc["forecast"]})
            confidence_out.append({
                "date": future_labels[i] if i < len(future_labels) else f"+{i+1}",
                "lower": fc["lower_bound"],
                "upper": fc["upper_bound"],
            })

        model_summary = raw_result.get("model_summary", {})
        result = {
            "historical": historical,
            "forecast": forecast_out,
            "confidence_intervals": confidence_out,
            "model_info": {
                "model": raw_result.get("model_type", "ARIMA"),
                "order": str(model_summary.get("order", "")),
                "aic": model_summary.get("aic"),
                "bic": model_summary.get("bic"),
            },
            "performance": raw_result.get("performance", {}),
        }
        result = convert_numpy_types(result)
        return {"success": True, **result}

    except HTTPException:
        raise
    except Exception as e:
        return {"success": False, "error": str(e)}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
