"""
다양한 알고리즘 기반 이상치 탐지 모듈
"""
import pandas as pd
import numpy as np
from typing import Dict, Any, List, Optional
from pyod.models.iforest import IForest
from pyod.models.lof import LOF
from pyod.models.knn import KNN
from pyod.models.ocsvm import OCSVM
from sklearn.preprocessing import StandardScaler
import warnings

warnings.filterwarnings('ignore')


class AnomalyDetector:
    """이상치 탐지 분석기"""
    
    def __init__(self, method: str = "iforest", contamination: float = 0.1):
        """
        Args:
            method: 탐지 알고리즘
                - "iforest": Isolation Forest
                - "lof": Local Outlier Factor
                - "knn": K-Nearest Neighbors
                - "ocsvm": One-Class SVM
            contamination: 이상치 비율 (0.0 ~ 0.5)
        """
        self.method = method
        self.contamination = contamination
        self.model = None
        self.scaler = StandardScaler()
        self.feature_names = []
        
    def _prepare_features(self, data: pd.DataFrame, feature_cols: List[str] = None) -> pd.DataFrame:
        """특성 준비 및 정규화"""
        df = data.copy()
        
        # 특성 컬럼 자동 선택 (숫자형만)
        if feature_cols is None:
            feature_cols = df.select_dtypes(include=[np.number]).columns.tolist()
        
        if len(feature_cols) == 0:
            raise ValueError("숫자형 특성이 없습니다")
        
        # 결측치 제거
        df = df[feature_cols].dropna()
        
        if len(df) < 10:
            raise ValueError("샘플 수가 부족합니다 (최소 10개 필요)")
        
        self.feature_names = feature_cols
        
        return df
    
    def _initialize_model(self) -> Any:
        """모델 초기화"""
        if self.method == "iforest":
            return IForest(contamination=self.contamination, random_state=42)
        elif self.method == "lof":
            return LOF(contamination=self.contamination, n_neighbors=20)
        elif self.method == "knn":
            return KNN(contamination=self.contamination, n_neighbors=5)
        elif self.method == "ocsvm":
            return OCSVM(contamination=self.contamination)
        else:
            raise ValueError(f"알 수 없는 탐지 방법: {self.method}")
    
    def detect_anomalies(self, data: pd.DataFrame, feature_cols: List[str] = None) -> Dict[str, Any]:
        """이상치 탐지 수행"""
        try:
            # 데이터 준비
            X = self._prepare_features(data, feature_cols)
            
            # 데이터 정규화
            X_scaled = self.scaler.fit_transform(X)
            
            # 모델 초기화 및 학습
            self.model = self._initialize_model()
            self.model.fit(X_scaled)
            
            # 이상치 예측 (0: 정상, 1: 이상치)
            predictions = self.model.predict(X_scaled)
            
            # 이상치 점수 (높을수록 이상)
            scores = self.model.decision_function(X_scaled)
            
            # 결과 정리
            anomaly_indices = np.where(predictions == 1)[0]
            normal_indices = np.where(predictions == 0)[0]
            
            # 이상치 상세 정보
            anomalies = []
            for idx in anomaly_indices:
                anomaly_info = {
                    "index": int(idx),
                    "anomaly_score": float(scores[idx]),
                    "values": {col: float(X.iloc[idx][col]) for col in self.feature_names}
                }
                anomalies.append(anomaly_info)
            
            # 이상치 점수 순으로 정렬
            anomalies.sort(key=lambda x: x['anomaly_score'], reverse=True)
            
            # 통계 정보
            stats = {
                "total_samples": len(X),
                "n_anomalies": len(anomaly_indices),
                "n_normal": len(normal_indices),
                "anomaly_ratio": float(len(anomaly_indices) / len(X)),
                "score_mean": float(np.mean(scores)),
                "score_std": float(np.std(scores)),
                "score_min": float(np.min(scores)),
                "score_max": float(np.max(scores))
            }
            
            return {
                "method": self.method,
                "contamination": self.contamination,
                "n_features": len(self.feature_names),
                "feature_names": self.feature_names,
                "statistics": stats,
                "anomalies": anomalies[:50],  # 상위 50개만
                "all_scores": [float(s) for s in scores],
                "predictions": [int(p) for p in predictions]
            }
            
        except Exception as e:
            return {"error": str(e)}
    
    def detect_timeseries_anomalies(self, data: pd.DataFrame, value_col: str,
                                   date_col: str = None, window_size: int = 10,
                                   threshold: float = 3.0) -> Dict[str, Any]:
        """시계열 데이터의 이상치 탐지 (통계적 방법)"""
        try:
            df = data.copy()
            
            # 날짜 컬럼 처리
            if date_col and date_col in df.columns:
                df[date_col] = pd.to_datetime(df[date_col])
                df = df.sort_values(date_col)
            
            values = df[value_col].dropna()
            
            if len(values) < window_size * 2:
                raise ValueError(f"데이터가 부족합니다 (최소 {window_size * 2}개 필요)")
            
            # 이동 평균 및 표준편차 계산
            rolling_mean = values.rolling(window=window_size, center=True).mean()
            rolling_std = values.rolling(window=window_size, center=True).std()
            
            # Z-score 기반 이상치 탐지
            z_scores = np.abs((values - rolling_mean) / rolling_std)
            anomaly_mask = z_scores > threshold
            
            # 이상치 인덱스 추출
            anomaly_indices = np.where(anomaly_mask)[0]
            
            # 이상치 상세 정보
            anomalies = []
            for idx in anomaly_indices:
                anomalies.append({
                    "index": int(idx),
                    "value": float(values.iloc[idx]),
                    "expected_value": float(rolling_mean.iloc[idx]) if not np.isnan(rolling_mean.iloc[idx]) else None,
                    "z_score": float(z_scores.iloc[idx]) if not np.isnan(z_scores.iloc[idx]) else None,
                    "deviation": float(values.iloc[idx] - rolling_mean.iloc[idx]) if not np.isnan(rolling_mean.iloc[idx]) else None
                })
            
            # 통계 정보
            stats = {
                "total_samples": len(values),
                "n_anomalies": len(anomaly_indices),
                "anomaly_ratio": float(len(anomaly_indices) / len(values)),
                "mean_value": float(np.mean(values)),
                "std_value": float(np.std(values)),
                "median_value": float(np.median(values))
            }
            
            return {
                "method": "statistical_zscore",
                "window_size": window_size,
                "threshold": threshold,
                "statistics": stats,
                "anomalies": anomalies,
                "all_values": [float(v) for v in values],
                "rolling_mean": [float(v) if not np.isnan(v) else None for v in rolling_mean],
                "z_scores": [float(v) if not np.isnan(v) else None for v in z_scores]
            }
            
        except Exception as e:
            return {"error": str(e)}
