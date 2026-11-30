"""
스키마 브라우저 모듈

DuckDB UI Workflows 기사에서 영감받은 기능:
- 컬럼명, 타입, 샘플값 즉시 미리보기
- 컬럼별 기초 통계 정보
- 데이터 품질 요약
"""
import pandas as pd
import numpy as np
from typing import Dict, Any, List, Optional
from datetime import datetime
import warnings

warnings.filterwarnings('ignore')


class SchemaBrowser:
    """데이터셋 스키마 브라우저 - Enterprise급 컬럼 정보 제공"""
    
    def __init__(self):
        self.df = None
        
    def analyze_schema(self, data: pd.DataFrame, sample_size: int = 5) -> Dict[str, Any]:
        """
        데이터셋 스키마 종합 분석
        
        Args:
            data: 분석할 데이터프레임
            sample_size: 샘플값 개수 (기본 5개)
            
        Returns:
            스키마 분석 결과 딕셔너리
        """
        try:
            self.df = data.copy()
            n_rows, n_cols = self.df.shape
            
            columns_info = self._analyze_columns(sample_size)
            
            data_preview = self._get_data_preview(10)
            
            quick_stats = self._get_quick_statistics()
            
            return {
                "success": True,
                "type": "schema_browser",
                "dataset_shape": {
                    "rows": n_rows,
                    "columns": n_cols,
                    "memory_usage_mb": round(self.df.memory_usage(deep=True).sum() / (1024 * 1024), 2)
                },
                "columns_info": columns_info,
                "data_preview": data_preview,
                "quick_stats": quick_stats
            }
            
        except Exception as e:
            return {
                "success": False,
                "error": str(e),
                "type": "schema_browser"
            }
    
    def _analyze_columns(self, sample_size: int) -> List[Dict[str, Any]]:
        """컬럼별 상세 분석"""
        columns_info = []
        
        for col in self.df.columns:
            col_data = self.df[col]
            
            dtype_raw = str(col_data.dtype)
            semantic_type = self._detect_semantic_type(col_data, dtype_raw)
            
            non_null_count = col_data.notna().sum()
            null_count = col_data.isna().sum()
            null_pct = round((null_count / len(col_data)) * 100, 1) if len(col_data) > 0 else 0
            
            unique_count = col_data.nunique()
            unique_pct = round((unique_count / non_null_count) * 100, 1) if non_null_count > 0 else 0
            
            sample_values = self._get_sample_values(col_data, sample_size)
            
            col_stats = self._get_column_statistics(col_data, semantic_type)
            
            columns_info.append({
                "name": col,
                "dtype_raw": dtype_raw,
                "semantic_type": semantic_type,
                "semantic_type_korean": self._get_type_korean(semantic_type),
                "non_null_count": int(non_null_count),
                "null_count": int(null_count),
                "null_pct": null_pct,
                "unique_count": int(unique_count),
                "unique_pct": unique_pct,
                "sample_values": sample_values,
                "statistics": col_stats
            })
        
        return columns_info
    
    def _detect_semantic_type(self, col_data: pd.Series, dtype_raw: str) -> str:
        """의미론적 데이터 타입 감지"""
        if 'datetime' in dtype_raw or 'date' in dtype_raw:
            return 'datetime'
        
        if 'int' in dtype_raw or 'float' in dtype_raw:
            return 'numeric'
        
        if 'bool' in dtype_raw:
            return 'boolean'
        
        if dtype_raw == 'object' or 'string' in dtype_raw:
            sample = col_data.dropna().head(100)
            
            if len(sample) > 0:
                try:
                    pd.to_datetime(sample, errors='raise')
                    return 'datetime'
                except:
                    pass
                
                try:
                    numeric_sample = pd.to_numeric(sample, errors='raise')
                    return 'numeric'
                except:
                    pass
                
                unique_ratio = col_data.nunique() / len(col_data.dropna()) if len(col_data.dropna()) > 0 else 0
                if unique_ratio < 0.05:
                    return 'categorical'
                elif unique_ratio < 0.5:
                    return 'categorical'
                else:
                    avg_len = sample.astype(str).str.len().mean()
                    if avg_len > 50:
                        return 'text'
                    return 'string'
        
        return 'unknown'
    
    def _get_type_korean(self, semantic_type: str) -> str:
        """타입 한국어 변환"""
        type_map = {
            'numeric': '숫자',
            'categorical': '범주형',
            'datetime': '날짜/시간',
            'boolean': '참/거짓',
            'string': '문자열',
            'text': '텍스트',
            'unknown': '알 수 없음'
        }
        return type_map.get(semantic_type, semantic_type)
    
    def _get_sample_values(self, col_data: pd.Series, sample_size: int) -> List[str]:
        """샘플값 추출 (다양한 값 포함)"""
        non_null = col_data.dropna()
        
        if len(non_null) == 0:
            return []
        
        if non_null.nunique() <= sample_size:
            samples = non_null.unique()[:sample_size]
        else:
            samples = non_null.sample(min(sample_size, len(non_null)), random_state=42).values
        
        result = []
        for val in samples:
            str_val = str(val)
            if len(str_val) > 50:
                str_val = str_val[:47] + '...'
            result.append(str_val)
        
        return result
    
    def _get_column_statistics(self, col_data: pd.Series, semantic_type: str) -> Dict[str, Any]:
        """컬럼별 통계 계산"""
        stats = {}
        non_null = col_data.dropna()
        
        if semantic_type == 'numeric':
            try:
                numeric_data = pd.to_numeric(non_null, errors='coerce').dropna()
                if len(numeric_data) > 0:
                    stats = {
                        "min": self._safe_number(numeric_data.min()),
                        "max": self._safe_number(numeric_data.max()),
                        "mean": self._safe_number(numeric_data.mean()),
                        "median": self._safe_number(numeric_data.median()),
                        "std": self._safe_number(numeric_data.std()),
                        "q1": self._safe_number(numeric_data.quantile(0.25)),
                        "q3": self._safe_number(numeric_data.quantile(0.75))
                    }
            except:
                pass
                
        elif semantic_type == 'categorical':
            try:
                value_counts = non_null.value_counts()
                top_values = value_counts.head(5).to_dict()
                stats = {
                    "top_values": {str(k): int(v) for k, v in top_values.items()},
                    "mode": str(value_counts.index[0]) if len(value_counts) > 0 else None,
                    "mode_count": int(value_counts.iloc[0]) if len(value_counts) > 0 else 0
                }
            except:
                pass
                
        elif semantic_type == 'datetime':
            try:
                dt_data = pd.to_datetime(non_null, errors='coerce').dropna()
                if len(dt_data) > 0:
                    stats = {
                        "min": str(dt_data.min()),
                        "max": str(dt_data.max()),
                        "range_days": (dt_data.max() - dt_data.min()).days
                    }
            except:
                pass
                
        elif semantic_type in ['string', 'text']:
            try:
                lengths = non_null.astype(str).str.len()
                stats = {
                    "avg_length": round(lengths.mean(), 1),
                    "min_length": int(lengths.min()),
                    "max_length": int(lengths.max())
                }
            except:
                pass
        
        return stats
    
    def _safe_number(self, val) -> Optional[float]:
        """안전한 숫자 변환"""
        try:
            if pd.isna(val) or np.isinf(val):
                return None
            return round(float(val), 4)
        except:
            return None
    
    def _get_data_preview(self, n_rows: int) -> Dict[str, Any]:
        """데이터 미리보기"""
        preview_df = self.df.head(n_rows)
        
        columns = list(preview_df.columns)
        rows = []
        for _, row in preview_df.iterrows():
            row_data = []
            for val in row:
                str_val = str(val) if not pd.isna(val) else ''
                if len(str_val) > 100:
                    str_val = str_val[:97] + '...'
                row_data.append(str_val)
            rows.append(row_data)
        
        return {
            "columns": columns,
            "rows": rows,
            "total_rows": len(self.df)
        }
    
    def _get_quick_statistics(self) -> Dict[str, Any]:
        """전체 데이터셋 빠른 통계"""
        numeric_cols = self.df.select_dtypes(include=[np.number]).columns.tolist()
        categorical_cols = [col for col in self.df.columns if col not in numeric_cols]
        
        total_missing = self.df.isnull().sum().sum()
        total_cells = self.df.size
        missing_pct = round((total_missing / total_cells) * 100, 1) if total_cells > 0 else 0
        
        complete_rows = len(self.df.dropna())
        complete_rows_pct = round((complete_rows / len(self.df)) * 100, 1) if len(self.df) > 0 else 0
        
        return {
            "numeric_columns": len(numeric_cols),
            "categorical_columns": len(categorical_cols),
            "total_missing_values": int(total_missing),
            "missing_pct": missing_pct,
            "complete_rows": complete_rows,
            "complete_rows_pct": complete_rows_pct,
            "duplicate_rows": int(self.df.duplicated().sum())
        }


def analyze_schema(data: pd.DataFrame, sample_size: int = 5) -> Dict[str, Any]:
    """스키마 분석 헬퍼 함수"""
    browser = SchemaBrowser()
    return browser.analyze_schema(data, sample_size)
