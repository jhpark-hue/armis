EXPECTED_COLUMNS = [
    'customer_id',
    'age_group',
    'gender',
    'departure_station',
    'arrival_station',
    'route',
    'distance',
    'fare',
    'train_class',
    'purchase_date',
    'departure_date',
    'lead_time',
    'weekday',
]

# 자동 컬럼명 매핑: CSV 컬럼명 → 시스템 표준 컬럼명
# 사용자가 업로드한 다양한 컬럼명을 시스템 컬럼명으로 자동 변환
COLUMN_NAME_MAPPING = {
    # customer_id 매핑
    '고객ID': 'customer_id',
    '고객id': 'customer_id',
    '고객_id': 'customer_id',
    '고객번호': 'customer_id',
    '회원번호': 'customer_id',
    '회원ID': 'customer_id',
    '고객관리번호': 'customer_id',
    'customerid': 'customer_id',
    'cust_id': 'customer_id',
    'id': 'customer_id',
    
    # age_group 매핑
    '연령대': 'age_group',
    '연령': 'age_group',
    '나이': 'age_group',
    '나이대': 'age_group',
    '연령구분': 'age_group',
    '연령그룹': 'age_group',
    'age': 'age_group',
    'agegroup': 'age_group',
    
    # gender 매핑
    '성별': 'gender',
    '성별구분': 'gender',
    'sex': 'gender',
    
    # departure_station 매핑
    '출발역': 'departure_station',
    '출발지': 'departure_station',
    '출발역명': 'departure_station',
    '시작역': 'departure_station',
    'departure': 'departure_station',
    'from_station': 'departure_station',
    'from': 'departure_station',
    
    # arrival_station 매핑
    '도착역': 'arrival_station',
    '도착지': 'arrival_station',
    '도착역명': 'arrival_station',
    '종착역': 'arrival_station',
    'arrival': 'arrival_station',
    'to_station': 'arrival_station',
    'to': 'arrival_station',
    
    # route 매핑
    '노선': 'route',
    '구간': 'route',
    '경로': 'route',
    '노선명': 'route',
    'line': 'route',
    
    # distance 매핑
    '거리': 'distance',
    '운행거리': 'distance',
    '이동거리': 'distance',
    '거리(km)': 'distance',
    'dist': 'distance',
    'km': 'distance',
    
    # fare 매핑
    '운임': 'fare',
    '요금': 'fare',
    '가격': 'fare',
    '금액': 'fare',
    '결제금액': 'fare',
    '영수총액': 'fare',
    '운송수익': 'fare',
    '운임금액': 'fare',
    'price': 'fare',
    'amount': 'fare',
    
    # train_class 매핑
    '열차등급': 'train_class',
    '좌석등급': 'train_class',
    '등급': 'train_class',
    '객실등급': 'train_class',
    '좌석종류': 'train_class',
    'class': 'train_class',
    'seat_class': 'train_class',
    
    # purchase_date 매핑
    '구매일': 'purchase_date',
    '구매일자': 'purchase_date',
    '결제일': 'purchase_date',
    '결제일자': 'purchase_date',
    '예매일': 'purchase_date',
    '예약일': 'purchase_date',
    '발매일': 'purchase_date',
    '발매일자': 'purchase_date',
    '발권일': 'purchase_date',
    '발권일자': 'purchase_date',
    'buy_date': 'purchase_date',
    'order_date': 'purchase_date',
    
    # departure_date 매핑
    '출발일': 'departure_date',
    '출발일자': 'departure_date',
    '승차일': 'departure_date',
    '승차일자': 'departure_date',
    '이용일': 'departure_date',
    '이용일자': 'departure_date',
    '여행일': 'departure_date',
    '탑승일': 'departure_date',
    '탑승일자': 'departure_date',
    'travel_date': 'departure_date',
    'trip_date': 'departure_date',
    
    # lead_time 매핑
    '예매기간': 'lead_time',
    '예약기간': 'lead_time',
    '사전예매일수': 'lead_time',
    '선구매일수': 'lead_time',
    '리드타임': 'lead_time',
    '사전구매일수': 'lead_time',
    'booking_days': 'lead_time',
    'advance_days': 'lead_time',
    
    # weekday 매핑
    '요일': 'weekday',
    '출발요일': 'weekday',
    '이용요일': 'weekday',
    '승차요일': 'weekday',
    'day': 'weekday',
    'day_of_week': 'weekday',
    
    # gender 추가 매핑
    '성별코드': 'gender',
    '성별구분코드': 'gender',
}

GENDER_MAP = {
    'M': '남성',
    'F': '여성',
    '남': '남성',
    '여': '여성',
    '남자': '남성',
    '여자': '여성',
    'male': '남성',
    'female': '여성',
    'Male': '남성',
    'Female': '여성',
}

WEEKDAY_MAP = {
    '월': 0, '화': 1, '수': 2, '목': 3, '금': 4, '토': 5, '일': 6,
    '월요일': 0, '화요일': 1, '수요일': 2, '목요일': 3, '금요일': 4, '토요일': 5, '일요일': 6,
    'Mon': 0, 'Tue': 1, 'Wed': 2, 'Thu': 3, 'Fri': 4, 'Sat': 5, 'Sun': 6,
    'Monday': 0, 'Tuesday': 1, 'Wednesday': 2, 'Thursday': 3, 'Friday': 4, 'Saturday': 5, 'Sunday': 6,
    0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6,
}

TRAIN_CLASS_MAP = {
    '일반실': 'standard',
    '우등실': 'premium',
    '특실': 'first_class',
    '일반': 'standard',
    '우등': 'premium',
    '특등': 'first_class',
    'standard': 'standard',
    'premium': 'premium',
    'first': 'first_class',
}


def apply_column_mapping(columns: list) -> dict:
    """
    CSV 컬럼명을 시스템 표준 컬럼명으로 매핑
    None, 빈 문자열, 비문자열 값을 안전하게 처리
    
    Args:
        columns: 원본 컬럼명 리스트
        
    Returns:
        {원본컬럼명: 시스템컬럼명} 딕셔너리
    """
    mapping = {}
    
    # 소문자 버전의 매핑도 생성
    lower_mapping = {k.lower(): v for k, v in COLUMN_NAME_MAPPING.items()}
    
    for col in columns:
        # None/비문자열 안전 처리
        if col is None:
            continue
        
        col_str = str(col).strip()
        if not col_str:
            continue
            
        col_lower = col_str.lower()
        
        # 1. 정확히 일치하는 경우
        if col_str in COLUMN_NAME_MAPPING:
            mapping[col_str] = COLUMN_NAME_MAPPING[col_str]
        # 2. 소문자로 일치하는 경우
        elif col_lower in lower_mapping:
            mapping[col_str] = lower_mapping[col_lower]
        # 3. 이미 표준 컬럼명인 경우
        elif col_str in EXPECTED_COLUMNS:
            mapping[col_str] = col_str
        elif col_lower in [c.lower() for c in EXPECTED_COLUMNS]:
            # 대소문자만 다른 경우
            for expected in EXPECTED_COLUMNS:
                if col_lower == expected.lower():
                    mapping[col_str] = expected
                    break
        # 4. 매핑되지 않은 컬럼은 그대로 유지
        else:
            mapping[col_str] = col_str
    
    return mapping


def rename_columns(data: list, columns: list = None) -> tuple:
    """
    데이터의 컬럼명을 시스템 표준 컬럼명으로 변환
    None 값과 빈 컬럼을 안전하게 처리
    
    Args:
        data: 데이터 리스트 (딕셔너리 리스트 또는 배열의 배열)
        columns: 원본 컬럼명 리스트 (딕셔너리 리스트인 경우 None 가능)
        
    Returns:
        (변환된 데이터, 변환된 컬럼명, 매핑 정보)
    """
    # 데이터가 비어있으면 그대로 반환
    if not data:
        return data, columns or [], {}
    
    # 딕셔너리 리스트인 경우 컬럼명 추출
    if isinstance(data[0], dict):
        if columns is None:
            columns = list(data[0].keys())
    
    if not columns:
        return data, [], {}
    
    # None 값 필터링
    safe_columns = [str(c) if c is not None else '' for c in columns]
    
    mapping = apply_column_mapping(safe_columns)
    new_columns = [mapping.get(str(col) if col is not None else '', str(col) if col is not None else '') for col in columns]
    
    # 데이터가 딕셔너리 리스트인 경우
    if data and isinstance(data[0], dict):
        new_data = []
        for row in data:
            new_row = {}
            for key, value in row.items():
                key_str = str(key) if key is not None else ''
                new_key = mapping.get(key_str, key_str)
                new_row[new_key] = value
            new_data.append(new_row)
        return new_data, new_columns, mapping
    
    # 데이터가 배열의 배열인 경우 (컬럼명만 변경)
    return data, new_columns, mapping
