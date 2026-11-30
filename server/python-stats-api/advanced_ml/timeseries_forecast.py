"""
ARIMA/SARIMA 기반 시계열 예측 모듈
"""
import pandas as pd
import numpy as np
from typing import Dict, Any, List, Optional, Tuple
from pmdarima import auto_arima
from statsmodels.tsa.stattools import adfuller, kpss
from statsmodels.graphics.tsaplots import plot_acf, plot_pacf
import warnings

warnings.filterwarnings('ignore')


class TimeSeriesForecaster:
    """시계열 예측 분석기 (ARIMA/SARIMA)"""
    
    def __init__(self, seasonal: bool = False, m: int = 12):
        """
        Args:
            seasonal: 계절성 포함 여부 (SARIMA)
            m: 계절 주기 (월별=12, 분기별=4, 주별=52)
        """
        self.seasonal = seasonal
        self.m = m
        self.model = None
        self.fitted_values = None
        
    def _check_stationarity(self, series: pd.Series) -> Dict[str, Any]:
        """정상성 검정 (ADF, KPSS)"""
        try:
            # ADF 검정 (귀무가설: 비정상성)
            adf_result = adfuller(series.dropna())
            adf_stationary = adf_result[1] < 0.05  # p-value < 0.05면 정상성
            
            # KPSS 검정 (귀무가설: 정상성)
            kpss_result = kpss(series.dropna(), regression='c')
            kpss_stationary = kpss_result[1] > 0.05  # p-value > 0.05면 정상성
            
            return {
                "adf_statistic": float(adf_result[0]),
                "adf_pvalue": float(adf_result[1]),
                "adf_stationary": bool(adf_stationary),
                "kpss_statistic": float(kpss_result[0]),
                "kpss_pvalue": float(kpss_result[1]),
                "kpss_stationary": bool(kpss_stationary),
                "is_stationary": bool(adf_stationary and kpss_stationary)
            }
        except Exception as e:
            return {
                "error": str(e),
                "is_stationary": False
            }
    
    def fit_and_forecast(self, data: pd.DataFrame, value_col: str, 
                        date_col: str = None, forecast_periods: int = 12,
                        auto_select: bool = True) -> Dict[str, Any]:
        """모델 피팅 및 예측"""
        try:
            # 데이터 준비
            df = data.copy()
            
            # 날짜 컬럼 처리
            if date_col and date_col in df.columns:
                df[date_col] = pd.to_datetime(df[date_col].astype(str), errors="coerce")
                df = df.dropna(subset=[date_col])
                df = df.sort_values(date_col)
                df.set_index(date_col, inplace=True)
            
            # 시계열 데이터 추출
            series = pd.to_numeric(df[value_col], errors="coerce").replace([np.inf, -np.inf], np.nan).dropna()
            
            if len(series) < 20:
                raise ValueError("시계열 데이터가 부족합니다 (최소 20개 필요)")
            
            # 정상성 검정
            stationarity = self._check_stationarity(series)
            
            # 자동 모델 선택 (Auto ARIMA)
            if auto_select:
                if self.seasonal:
                    self.model = auto_arima(
                        series,
                        seasonal=True,
                        m=self.m,
                        max_p=3, max_q=3, max_P=2, max_Q=2,
                        d=None, D=None,
                        start_p=0, start_q=0, start_P=0, start_Q=0,
                        trace=False,
                        error_action='ignore',
                        suppress_warnings=True,
                        stepwise=True
                    )
                else:
                    self.model = auto_arima(
                        series,
                        seasonal=False,
                        max_p=5, max_q=5,
                        d=None,
                        start_p=0, start_q=0,
                        trace=False,
                        error_action='ignore',
                        suppress_warnings=True,
                        stepwise=True
                    )
            
            # 모델 요약
            model_summary = {
                "order": self.model.order,
                "seasonal_order": self.model.seasonal_order if self.seasonal else None,
                "aic": float(self.model.aic()),
                "bic": float(self.model.bic())
            }
            
            # 적합값 (fitted values)
            self.fitted_values = self.model.predict_in_sample()
            
            # 예측
            forecast, conf_int = self.model.predict(
                n_periods=forecast_periods,
                return_conf_int=True,
                alpha=0.05  # 95% 신뢰구간
            )
            
            # 예측 결과 포맷
            forecast_values = np.asarray(forecast)
            forecast_results = []
            for i in range(forecast_periods):
                forecast_results.append({
                    "period": i + 1,
                    "forecast": float(forecast_values[i]),
                    "lower_bound": float(conf_int[i, 0]),
                    "upper_bound": float(conf_int[i, 1])
                })
            
            # 모델 성능 지표
            residuals = self.model.resid()
            performance = {
                "mean_residual": float(np.mean(residuals)),
                "std_residual": float(np.std(residuals)),
                "mae": float(np.mean(np.abs(residuals))),
                "rmse": float(np.sqrt(np.mean(residuals**2)))
            }
            
            return {
                "model_type": "SARIMA" if self.seasonal else "ARIMA",
                "model_summary": model_summary,
                "stationarity_test": stationarity,
                "n_observations": len(series),
                "forecast_periods": forecast_periods,
                "forecast": forecast_results,
                "performance": performance,
                "historical_data": [
                    {"index": int(i), "value": float(v)} 
                    for i, v in enumerate(series.values)
                ]
            }
            
        except Exception as e:
            return {"error": str(e)}
    
    def detect_seasonality(self, data: pd.DataFrame, value_col: str, 
                          max_lag: int = 24) -> Dict[str, Any]:
        """계절성 탐지 (ACF/PACF 분석)"""
        try:
            series = data[value_col].dropna()
            
            if len(series) < max_lag:
                raise ValueError(f"데이터가 부족합니다 (최소 {max_lag}개 필요)")
            
            # ACF/PACF 계산 (statsmodels의 plot 함수 대신 직접 계산)
            from statsmodels.tsa.stattools import acf, pacf
            
            acf_values = acf(series, nlags=min(max_lag, len(series) - 1))
            pacf_values = pacf(series, nlags=min(max_lag, len(series) - 1))
            
            # 주요 계절 주기 후보 검출
            seasonal_lags = []
            threshold = 1.96 / np.sqrt(len(series))  # 95% 신뢰구간
            
            for lag in range(4, min(max_lag, len(acf_values))):
                if abs(acf_values[lag]) > threshold:
                    seasonal_lags.append({
                        "lag": int(lag),
                        "acf_value": float(acf_values[lag])
                    })
            
            return {
                "has_seasonality": len(seasonal_lags) > 0,
                "detected_periods": seasonal_lags[:5],  # 상위 5개만
                "acf_values": [float(v) for v in acf_values[:max_lag]],
                "pacf_values": [float(v) for v in pacf_values[:max_lag]]
            }
            
        except Exception as e:
            return {"error": str(e)}
