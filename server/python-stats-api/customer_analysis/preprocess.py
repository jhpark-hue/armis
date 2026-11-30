import pandas as pd
import numpy as np
from typing import Dict, Any, List
from .constants import EXPECTED_COLUMNS, GENDER_MAP, WEEKDAY_MAP, TRAIN_CLASS_MAP


class CustomerDataPreprocessor:
    def __init__(self, data: List[List[Any]], columns: List[str]):
        self.raw_data = data
        self.columns = columns
        self.df = None
    
    def validate_schema(self) -> Dict[str, Any]:
        missing_cols = set(EXPECTED_COLUMNS) - set(self.columns)
        extra_cols = set(self.columns) - set(EXPECTED_COLUMNS)
        matched_cols = set(EXPECTED_COLUMNS) & set(self.columns)
        
        MINIMUM_REQUIRED = {'customer_id'}
        missing_required = MINIMUM_REQUIRED - set(self.columns)
        
        is_valid = len(missing_required) == 0 and len(matched_cols) >= 3
        
        return {
            "valid": is_valid,
            "missing_columns": list(missing_cols),
            "matched_columns": list(matched_cols),
            "extra_columns": list(extra_cols),
            "total_columns": len(self.columns),
        }
    
    def preprocess(self) -> pd.DataFrame:
        self.df = pd.DataFrame(self.raw_data, columns=self.columns)
        
        self._convert_types()
        self._normalize_categorical()
        self._engineer_features()
        self._handle_missing()
        
        return self.df
    
    def _convert_types(self):
        if 'age_group' in self.df.columns:
            self.df['age_group'] = pd.to_numeric(self.df['age_group'], errors='coerce')
        
        if 'distance' in self.df.columns:
            self.df['distance'] = pd.to_numeric(self.df['distance'], errors='coerce')
        
        if 'fare' in self.df.columns:
            self.df['fare'] = pd.to_numeric(self.df['fare'], errors='coerce')
        
        if 'lead_time' in self.df.columns:
            self.df['lead_time'] = pd.to_numeric(self.df['lead_time'], errors='coerce')
        
        if 'purchase_date' in self.df.columns:
            self.df['purchase_date'] = pd.to_datetime(self.df['purchase_date'], errors='coerce')
        
        if 'departure_date' in self.df.columns:
            self.df['departure_date'] = pd.to_datetime(self.df['departure_date'], errors='coerce')
    
    def _normalize_categorical(self):
        if 'gender' in self.df.columns:
            self.df['gender_normalized'] = self.df['gender'].map(GENDER_MAP).fillna(self.df['gender'])
        
        if 'weekday' in self.df.columns:
            self.df['weekday_num'] = self.df['weekday'].map(WEEKDAY_MAP)
            if self.df['weekday_num'].isna().any():
                self.df['weekday_num'] = self.df['weekday_num'].fillna(-1).astype(int)
        
        if 'train_class' in self.df.columns:
            self.df['train_class_normalized'] = self.df['train_class'].map(TRAIN_CLASS_MAP).fillna(self.df['train_class'])
    
    def _engineer_features(self):
        if 'distance' in self.df.columns and 'fare' in self.df.columns:
            self.df['fare_per_km'] = self.df['fare'] / (self.df['distance'] + 1)
        
        if 'lead_time' in self.df.columns:
            self.df['booking_window'] = pd.cut(
                self.df['lead_time'],
                bins=[-1, 0, 3, 7, 14, 30, 999],
                labels=['당일', '1-3일', '4-7일', '1-2주', '2-4주', '1개월이상']
            )
        
        if 'age_group' in self.df.columns:
            self.df['age_category'] = pd.cut(
                self.df['age_group'],
                bins=[0, 30, 40, 50, 60, 999],
                labels=['청년층', '중년층1', '중년층2', '장년층', '노년층']
            )
        
        if 'weekday_num' in self.df.columns:
            self.df['is_weekend'] = self.df['weekday_num'].isin([5, 6]).astype(int)
    
    def _handle_missing(self):
        numeric_cols = self.df.select_dtypes(include=[np.number]).columns
        for col in numeric_cols:
            if self.df[col].isna().any():
                self.df[col] = self.df[col].fillna(self.df[col].median())
        
        categorical_cols = self.df.select_dtypes(include=['object', 'category']).columns
        for col in categorical_cols:
            if self.df[col].isna().any():
                self.df[col] = self.df[col].fillna('미상')
    
    def get_summary(self) -> Dict[str, Any]:
        if self.df is None:
            return {}
        
        return {
            "total_rows": len(self.df),
            "valid_rows": self.df.notna().all(axis=1).sum(),
            "missing_rates": self.df.isna().mean().to_dict(),
            "numeric_summary": self.df.describe().to_dict(),
        }
