"""
건강검진 분석 상수 및 컬럼 매핑 정의

사용자가 업로드한 CSV 파일의 컬럼명을 시스템 표준 컬럼명으로 자동 변환합니다.
"""

# 건강검진 데이터 표준 컬럼명
EXPECTED_COLUMNS = [
    '연령대',
    '소속명',
    '일반검진_건강구분',
    '간장질환',
    '고혈압',
    '당뇨',
    '비만',
    '이상지질혈증',
    '신장질환',
    '기타흉부질환',
    '난청',
    '빈혈',
    '기타_일반',
    '특수검진_건강구분',
    '심혈관계_특수',
    '신경계_특수',
    '위장관계_특수',
    '내분비계_특수',
    '호흡기계_특수',
]

# 자동 컬럼명 매핑: CSV 컬럼명 → 시스템 표준 컬럼명
COLUMN_NAME_MAPPING = {
    # 연령대 매핑
    '연령': '연령대',
    '나이': '연령대',
    '나이대': '연령대',
    'age': '연령대',
    'age_group': '연령대',
    'agegroup': '연령대',
    '연령구분': '연령대',
    '연령그룹': '연령대',
    
    # 소속명 매핑
    '부서': '소속명',
    '부서명': '소속명',
    '소속': '소속명',
    '직군': '소속명',
    '직종': '소속명',
    'department': '소속명',
    'dept': '소속명',
    
    # 일반검진 건강구분 매핑
    '일반검진': '일반검진_건강구분',
    '일반검진결과': '일반검진_건강구분',
    '일반건강구분': '일반검진_건강구분',
    '일반검진_결과': '일반검진_건강구분',
    '일반검진판정': '일반검진_건강구분',
    'general_health': '일반검진_건강구분',
    
    # 특수검진 건강구분 매핑
    '특수검진': '특수검진_건강구분',
    '특수검진결과': '특수검진_건강구분',
    '특수건강구분': '특수검진_건강구분',
    '특수검진_결과': '특수검진_건강구분',
    '특수검진판정': '특수검진_건강구분',
    'special_health': '특수검진_건강구분',
    
    # 간장질환 매핑
    '간장': '간장질환',
    '간질환': '간장질환',
    '간기능': '간장질환',
    '간': '간장질환',
    'liver': '간장질환',
    'liver_disease': '간장질환',
    
    # 고혈압 매핑
    '혈압': '고혈압',
    '혈압질환': '고혈압',
    'hypertension': '고혈압',
    'blood_pressure': '고혈압',
    'bp': '고혈압',
    
    # 당뇨 매핑
    '당뇨병': '당뇨',
    '혈당': '당뇨',
    'diabetes': '당뇨',
    'dm': '당뇨',
    
    # 비만 매핑
    '체중': '비만',
    'obesity': '비만',
    'weight': '비만',
    'bmi': '비만',
    
    # 이상지질혈증 매핑
    '지질혈증': '이상지질혈증',
    '고지혈증': '이상지질혈증',
    '콜레스테롤': '이상지질혈증',
    'dyslipidemia': '이상지질혈증',
    'cholesterol': '이상지질혈증',
    
    # 신장질환 매핑
    '신장': '신장질환',
    '콩팥': '신장질환',
    '신기능': '신장질환',
    'kidney': '신장질환',
    'renal': '신장질환',
    
    # 기타흉부질환 매핑
    '흉부': '기타흉부질환',
    '흉부질환': '기타흉부질환',
    '폐': '기타흉부질환',
    'chest': '기타흉부질환',
    'lung': '기타흉부질환',
    
    # 난청 매핑
    '청력': '난청',
    '귀': '난청',
    'hearing': '난청',
    'hearing_loss': '난청',
    
    # 빈혈 매핑
    '혈액': '빈혈',
    'anemia': '빈혈',
    
    # 기타_일반 매핑
    '기타일반': '기타_일반',
    '일반기타': '기타_일반',
    'other_general': '기타_일반',
    
    # 심혈관계_특수 매핑
    '심혈관': '심혈관계_특수',
    '심혈관계': '심혈관계_특수',
    '심장': '심혈관계_특수',
    'cardiovascular': '심혈관계_특수',
    'heart': '심혈관계_특수',
    
    # 신경계_특수 매핑
    '신경계': '신경계_특수',
    '신경': '신경계_특수',
    'nervous': '신경계_특수',
    'neurological': '신경계_특수',
    
    # 위장관계_특수 매핑
    '위장관': '위장관계_특수',
    '위장관계': '위장관계_특수',
    '소화기': '위장관계_특수',
    'gastrointestinal': '위장관계_특수',
    'gi': '위장관계_특수',
    
    # 내분비계_특수 매핑
    '내분비': '내분비계_특수',
    '내분비계': '내분비계_특수',
    'endocrine': '내분비계_특수',
    
    # 호흡기계_특수 매핑
    '호흡기': '호흡기계_특수',
    '호흡기계': '호흡기계_특수',
    'respiratory': '호흡기계_특수',
}

# 건강 상태 코드 매핑
HEALTH_STATUS_MAPPING = {
    # 정상
    '정상': 'A',
    'A': 'A',
    'A(B)': 'A',
    '양호': 'A',
    'normal': 'A',
    
    # 요관찰 (C)
    '요관찰': 'C',
    'C': 'C',
    'C1': 'C1',
    'C2': 'C2',
    'CN': 'CN',
    '관찰필요': 'C',
    '주의': 'C',
    
    # 요치료 (D)
    '요치료': 'D',
    'D': 'D',
    'D1': 'D1',
    'D2': 'D2',
    'DN': 'DN',
    '치료필요': 'D',
    '이상': 'D',
    
    # 미시행
    '미시행': 'no_check',
    '미검사': 'no_check',
    '미수검': 'no_check',
    '-': 'no_check',
    '': 'no_check',
    None: 'no_check',
}


def apply_column_mapping(columns: list) -> dict:
    """
    CSV 컬럼명을 시스템 표준 컬럼명으로 매핑
    
    Args:
        columns: 원본 컬럼명 리스트
        
    Returns:
        {원본컬럼명: 시스템컬럼명} 딕셔너리
    """
    mapping = {}
    
    # 소문자 버전의 매핑도 생성
    lower_mapping = {k.lower(): v for k, v in COLUMN_NAME_MAPPING.items() if isinstance(k, str)}
    
    for col in columns:
        if col is None:
            continue
            
        col_stripped = str(col).strip()
        col_lower = col_stripped.lower()
        
        # 1. 정확히 일치하는 경우
        if col_stripped in COLUMN_NAME_MAPPING:
            mapping[col_stripped] = COLUMN_NAME_MAPPING[col_stripped]
        # 2. 소문자로 일치하는 경우
        elif col_lower in lower_mapping:
            mapping[col_stripped] = lower_mapping[col_lower]
        # 3. 이미 표준 컬럼명인 경우
        elif col_stripped in EXPECTED_COLUMNS:
            mapping[col_stripped] = col_stripped
        # 4. 매핑되지 않은 컬럼은 그대로 유지
        else:
            mapping[col_stripped] = col_stripped
    
    return mapping


def rename_columns(data: list, columns: list = None) -> tuple:
    """
    데이터의 컬럼명을 시스템 표준 컬럼명으로 변환
    
    Args:
        data: 데이터 리스트 (딕셔너리 리스트 또는 배열의 배열)
        columns: 원본 컬럼명 리스트 (딕셔너리 리스트인 경우 None 가능)
        
    Returns:
        (변환된 데이터, 변환된 컬럼명, 매핑 정보)
    """
    # 딕셔너리 리스트인 경우 컬럼명 추출
    if data and isinstance(data[0], dict):
        if columns is None:
            columns = list(data[0].keys())
    
    if not columns:
        return data, [], {}
    
    mapping = apply_column_mapping(columns)
    new_columns = [mapping.get(col, col) for col in columns]
    
    # 데이터가 딕셔너리 리스트인 경우
    if data and isinstance(data[0], dict):
        new_data = []
        for row in data:
            new_row = {}
            for key, value in row.items():
                new_key = mapping.get(str(key), str(key))
                new_row[new_key] = value
            new_data.append(new_row)
        return new_data, new_columns, mapping
    
    # 데이터가 배열의 배열인 경우 (컬럼명만 변경)
    return data, new_columns, mapping


def normalize_health_status(value) -> str:
    """
    건강 상태 코드를 표준화
    
    Args:
        value: 원본 건강 상태 값
        
    Returns:
        표준화된 건강 상태 코드
    """
    if value is None:
        return 'no_check'
    
    value_str = str(value).strip()
    
    if value_str in HEALTH_STATUS_MAPPING:
        return HEALTH_STATUS_MAPPING[value_str]
    
    # 대문자로 변환하여 재시도
    value_upper = value_str.upper()
    if value_upper in HEALTH_STATUS_MAPPING:
        return HEALTH_STATUS_MAPPING[value_upper]
    
    # 매핑되지 않으면 원본 반환
    return value_str
