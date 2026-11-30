"""
CNN 기반 시계열/패턴 분석 모듈
"""
import pandas as pd
import numpy as np
from typing import Dict, Any, List, Optional, Tuple
import tensorflow as tf
from tensorflow import keras
from tensorflow.keras import layers, models
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler, LabelEncoder
from sklearn.metrics import accuracy_score, classification_report
import warnings

warnings.filterwarnings('ignore')
tf.get_logger().setLevel('ERROR')


class CNNPatternAnalyzer:
    """1D CNN 기반 시계열 패턴 분석기"""
    
    def __init__(self, task: str = "classification", sequence_length: int = 10):
        """
        Args:
            task: "classification" 또는 "regression"
            sequence_length: 시퀀스 길이 (윈도우 크기)
        """
        self.task = task
        self.sequence_length = sequence_length
        self.model = None
        self.scaler = StandardScaler()
        self.label_encoder = None
        self.history = None
        
    def _create_sequences(self, data: np.ndarray, labels: np.ndarray = None) -> Tuple[np.ndarray, np.ndarray]:
        """시퀀스 데이터 생성 (슬라이딩 윈도우)"""
        X, y = [], []
        
        for i in range(len(data) - self.sequence_length):
            X.append(data[i:i + self.sequence_length])
            if labels is not None:
                y.append(labels[i + self.sequence_length])
        
        return np.array(X), np.array(y) if labels is not None else None
    
    def _build_model(self, input_shape: Tuple, n_classes: int = None) -> keras.Model:
        """1D CNN 모델 구축"""
        model = models.Sequential([
            # 첫 번째 Conv1D 레이어
            layers.Conv1D(filters=64, kernel_size=3, activation='relu', input_shape=input_shape),
            layers.BatchNormalization(),
            layers.MaxPooling1D(pool_size=2),
            layers.Dropout(0.3),
            
            # 두 번째 Conv1D 레이어
            layers.Conv1D(filters=128, kernel_size=3, activation='relu'),
            layers.BatchNormalization(),
            layers.MaxPooling1D(pool_size=2),
            layers.Dropout(0.3),
            
            # Flatten 및 Dense 레이어
            layers.Flatten(),
            layers.Dense(100, activation='relu'),
            layers.Dropout(0.5),
        ])
        
        # 출력 레이어
        if self.task == "classification":
            if n_classes > 2:
                model.add(layers.Dense(n_classes, activation='softmax'))
                loss = 'sparse_categorical_crossentropy'
            else:
                model.add(layers.Dense(1, activation='sigmoid'))
                loss = 'binary_crossentropy'
            metrics = ['accuracy']
        else:
            model.add(layers.Dense(1))
            loss = 'mse'
            metrics = ['mae']
        
        # 모델 컴파일
        model.compile(
            optimizer=keras.optimizers.Adam(learning_rate=0.001),
            loss=loss,
            metrics=metrics
        )
        
        return model
    
    def train_and_evaluate(self, data: pd.DataFrame, value_col: str, 
                          target_col: str = None, epochs: int = 50,
                          batch_size: int = 32, validation_split: float = 0.2) -> Dict[str, Any]:
        """모델 학습 및 평가"""
        try:
            df = data.copy()
            
            # 값 컬럼 추출
            values = df[value_col].values.reshape(-1, 1)
            
            # 데이터 정규화
            values_scaled = self.scaler.fit_transform(values)
            
            # 타겟 처리
            if target_col:
                targets = df[target_col].values
                
                if self.task == "classification":
                    self.label_encoder = LabelEncoder()
                    targets = self.label_encoder.fit_transform(targets)
                    n_classes = len(np.unique(targets))
                else:
                    n_classes = None
            else:
                # 타겟이 없으면 다음 값 예측 (auto-regression)
                targets = values_scaled[1:].flatten()
                values_scaled = values_scaled[:-1]
                n_classes = None
            
            # 시퀀스 생성
            X, y = self._create_sequences(values_scaled, targets)
            
            if len(X) < 20:
                raise ValueError("시퀀스가 부족합니다 (최소 20개 필요)")
            
            # 데이터 분할
            X_train, X_test, y_train, y_test = train_test_split(
                X, y, test_size=0.2, random_state=42
            )
            
            # 모델 구축
            input_shape = (X_train.shape[1], X_train.shape[2])
            self.model = self._build_model(input_shape, n_classes)
            
            # 조기 종료 콜백
            early_stopping = keras.callbacks.EarlyStopping(
                monitor='val_loss',
                patience=10,
                restore_best_weights=True
            )
            
            # 모델 학습
            self.history = self.model.fit(
                X_train, y_train,
                validation_split=validation_split,
                epochs=epochs,
                batch_size=batch_size,
                callbacks=[early_stopping],
                verbose=0
            )
            
            # 예측
            y_pred_train = self.model.predict(X_train, verbose=0)
            y_pred_test = self.model.predict(X_test, verbose=0)
            
            # 성능 평가
            if self.task == "classification":
                if n_classes > 2:
                    y_pred_train_class = np.argmax(y_pred_train, axis=1)
                    y_pred_test_class = np.argmax(y_pred_test, axis=1)
                else:
                    y_pred_train_class = (y_pred_train > 0.5).astype(int).flatten()
                    y_pred_test_class = (y_pred_test > 0.5).astype(int).flatten()
                
                train_acc = float(accuracy_score(y_train, y_pred_train_class))
                test_acc = float(accuracy_score(y_test, y_pred_test_class))
                
                metrics = {
                    "train_accuracy": train_acc,
                    "test_accuracy": test_acc
                }
            else:
                train_mse = float(np.mean((y_train - y_pred_train.flatten())**2))
                test_mse = float(np.mean((y_test - y_pred_test.flatten())**2))
                
                metrics = {
                    "train_mse": train_mse,
                    "test_mse": test_mse,
                    "train_rmse": float(np.sqrt(train_mse)),
                    "test_rmse": float(np.sqrt(test_mse))
                }
            
            # 학습 히스토리
            training_history = {
                "loss": [float(v) for v in self.history.history['loss']],
                "val_loss": [float(v) for v in self.history.history['val_loss']],
                "epochs_trained": len(self.history.history['loss'])
            }
            
            return {
                "task": self.task,
                "sequence_length": self.sequence_length,
                "n_sequences": len(X),
                "train_samples": len(X_train),
                "test_samples": len(X_test),
                "model_summary": {
                    "total_params": int(self.model.count_params()),
                    "input_shape": list(input_shape)
                },
                "metrics": metrics,
                "training_history": training_history
            }
            
        except Exception as e:
            return {"error": str(e)}
    
    def predict_pattern(self, data: pd.DataFrame, value_col: str) -> Dict[str, Any]:
        """새로운 데이터의 패턴 예측"""
        try:
            if self.model is None:
                raise ValueError("모델이 학습되지 않았습니다")
            
            values = data[value_col].values.reshape(-1, 1)
            values_scaled = self.scaler.transform(values)
            
            # 시퀀스 생성
            X, _ = self._create_sequences(values_scaled)
            
            if len(X) == 0:
                raise ValueError(f"시퀀스를 생성할 수 없습니다 (최소 {self.sequence_length + 1}개 데이터 필요)")
            
            # 예측
            predictions = self.model.predict(X, verbose=0)
            
            # 결과 포맷
            if self.task == "classification":
                if self.label_encoder:
                    pred_classes = np.argmax(predictions, axis=1) if predictions.shape[1] > 1 else (predictions > 0.5).astype(int).flatten()
                    pred_labels = self.label_encoder.inverse_transform(pred_classes)
                    results = [{"index": int(i), "prediction": str(label)} for i, label in enumerate(pred_labels)]
                else:
                    results = [{"index": int(i), "prediction": int(p[0] > 0.5)} for i, p in enumerate(predictions)]
            else:
                results = [{"index": int(i), "prediction": float(p[0])} for i, p in enumerate(predictions)]
            
            return {
                "n_predictions": len(results),
                "predictions": results
            }
            
        except Exception as e:
            return {"error": str(e)}
