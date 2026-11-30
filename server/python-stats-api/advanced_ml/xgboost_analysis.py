"""
XGBoost 기반 분류/회귀 분석 모듈
"""
import pandas as pd
import numpy as np
from typing import Dict, Any, List, Optional
import xgboost as xgb
from sklearn.model_selection import train_test_split
from sklearn.metrics import (
    accuracy_score, precision_score, recall_score, f1_score,
    mean_squared_error, r2_score, mean_absolute_error
)
from sklearn.preprocessing import LabelEncoder
import warnings

warnings.filterwarnings('ignore')


class XGBoostAnalyzer:
    """XGBoost 기반 예측 분석기"""
    
    def __init__(self, task: str = "classification", test_size: float = 0.2, random_state: int = 42):
        """
        Args:
            task: "classification" 또는 "regression"
            test_size: 테스트 데이터 비율
            random_state: 랜덤 시드
        """
        self.task = task
        self.test_size = test_size
        self.random_state = random_state
        self.model = None
        self.label_encoders = {}
        self.feature_names = []
        
    def _prepare_data(self, data: pd.DataFrame, target_col: str, feature_cols: List[str] = None) -> tuple:
        """데이터 전처리 및 분할"""
        df = data.copy()
        
        # 특성 컬럼 자동 선택
        if feature_cols is None:
            feature_cols = [col for col in df.columns if col != target_col]
        
        # 누락값 제거
        df = df[feature_cols + [target_col]].dropna()
        
        if len(df) < 10:
            raise ValueError("샘플 수가 부족합니다 (최소 10개 필요)")
        
        X = df[feature_cols].copy()
        y = df[target_col].copy()
        
        # 카테고리 변수 인코딩
        for col in X.select_dtypes(include=['object', 'category']).columns:
            le = LabelEncoder()
            X[col] = le.fit_transform(X[col].astype(str))
            self.label_encoders[col] = le
        
        # 타겟 변수 처리 (분류인 경우)
        if self.task == "classification":
            if y.dtype == 'object' or y.dtype.name == 'category':
                le = LabelEncoder()
                y = le.fit_transform(y.astype(str))
                self.label_encoders['target'] = le
        
        self.feature_names = feature_cols
        
        # 데이터 분할
        X_train, X_test, y_train, y_test = train_test_split(
            X, y, test_size=self.test_size, random_state=self.random_state
        )
        
        return X_train, X_test, y_train, y_test
    
    def train_and_evaluate(self, data: pd.DataFrame, target_col: str, 
                          feature_cols: List[str] = None,
                          n_estimators: int = 100, max_depth: int = 6,
                          learning_rate: float = 0.1) -> Dict[str, Any]:
        """모델 학습 및 평가"""
        try:
            # 데이터 준비
            X_train, X_test, y_train, y_test = self._prepare_data(data, target_col, feature_cols)
            
            # 모델 설정
            if self.task == "classification":
                self.model = xgb.XGBClassifier(
                    n_estimators=n_estimators,
                    max_depth=max_depth,
                    learning_rate=learning_rate,
                    random_state=self.random_state,
                    eval_metric='logloss'
                )
            else:
                self.model = xgb.XGBRegressor(
                    n_estimators=n_estimators,
                    max_depth=max_depth,
                    learning_rate=learning_rate,
                    random_state=self.random_state,
                    eval_metric='rmse'
                )
            
            # 모델 학습
            self.model.fit(X_train, y_train)
            
            # 예측
            y_pred_train = self.model.predict(X_train)
            y_pred_test = self.model.predict(X_test)
            
            # 성능 평가
            if self.task == "classification":
                metrics = self._evaluate_classification(y_train, y_test, y_pred_train, y_pred_test)
            else:
                metrics = self._evaluate_regression(y_train, y_test, y_pred_train, y_pred_test)
            
            # 특성 중요도
            feature_importance = self._get_feature_importance()
            
            predictions_data = []
            for i in range(len(y_test)):
                entry: Dict[str, Any] = {
                    "index": i,
                    "actual": float(y_test.iloc[i]) if hasattr(y_test, 'iloc') else float(y_test[i]),
                    "predicted": float(y_pred_test[i]),
                }
                predictions_data.append(entry)
            
            return {
                "task": self.task,
                "target_column": target_col,
                "n_features": len(self.feature_names),
                "train_samples": len(X_train),
                "test_samples": len(X_test),
                "metrics": metrics,
                "feature_importance": feature_importance,
                "predictions": predictions_data,
                "model_params": {
                    "n_estimators": n_estimators,
                    "max_depth": max_depth,
                    "learning_rate": learning_rate
                }
            }
            
        except Exception as e:
            return {"error": str(e)}
    
    def _evaluate_classification(self, y_train, y_test, y_pred_train, y_pred_test) -> Dict[str, float]:
        """분류 모델 평가"""
        return {
            "train_accuracy": float(accuracy_score(y_train, y_pred_train)),
            "test_accuracy": float(accuracy_score(y_test, y_pred_test)),
            "precision": float(precision_score(y_test, y_pred_test, average='weighted', zero_division=0)),
            "recall": float(recall_score(y_test, y_pred_test, average='weighted', zero_division=0)),
            "f1_score": float(f1_score(y_test, y_pred_test, average='weighted', zero_division=0))
        }
    
    def _evaluate_regression(self, y_train, y_test, y_pred_train, y_pred_test) -> Dict[str, float]:
        """회귀 모델 평가"""
        return {
            "train_r2": float(r2_score(y_train, y_pred_train)),
            "test_r2": float(r2_score(y_test, y_pred_test)),
            "rmse": float(np.sqrt(mean_squared_error(y_test, y_pred_test))),
            "mae": float(mean_absolute_error(y_test, y_pred_test)),
            "mse": float(mean_squared_error(y_test, y_pred_test))
        }
    
    def _get_feature_importance(self) -> List[Dict[str, Any]]:
        """특성 중요도 추출"""
        if self.model is None:
            return []
        
        importance_scores = self.model.feature_importances_
        feature_importance = [
            {
                "feature": feature,
                "importance": float(score)
            }
            for feature, score in zip(self.feature_names, importance_scores)
        ]
        
        # 중요도 순으로 정렬
        feature_importance.sort(key=lambda x: x['importance'], reverse=True)
        
        return feature_importance
    
    def predict(self, new_data: pd.DataFrame) -> List[Any]:
        """새로운 데이터에 대한 예측"""
        if self.model is None:
            raise ValueError("모델이 학습되지 않았습니다")
        
        X = new_data[self.feature_names].copy()
        
        # 카테고리 변수 인코딩
        for col in X.select_dtypes(include=['object', 'category']).columns:
            if col in self.label_encoders:
                X[col] = self.label_encoders[col].transform(X[col].astype(str))
        
        predictions = self.model.predict(X)
        
        # 분류인 경우 레이블 디코딩
        if self.task == "classification" and 'target' in self.label_encoders:
            predictions = self.label_encoders['target'].inverse_transform(predictions)
        
        return predictions.tolist()
