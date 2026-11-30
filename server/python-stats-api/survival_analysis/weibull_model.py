"""
Weibull Time-to-Event Model
Deep Learning based Weibull regression for customer event prediction
Based on: Deep Customer Time-To-Event Modeling (Jeff Allard)
"""

import pandas as pd
import numpy as np
from typing import Dict, List, Any, Optional, Tuple
from scipy.stats import weibull_min
from scipy.optimize import minimize

try:
    from lifelines import WeibullFitter, WeibullAFTFitter
    LIFELINES_AVAILABLE = True
except ImportError:
    LIFELINES_AVAILABLE = False


class WeibullTimeToEventModel:
    """
    Weibull Distribution based Time-to-Event Model
    
    Key Parameters:
    - beta (shape): Controls the "slope" of the hazard curve
      - beta < 1: "Infant mortality" - high early risk that decreases
      - beta = 1: Constant risk over time (exponential distribution)
      - beta > 1: "Wear-out" - risk increases over time
    - eta (scale): Controls how stretched the distribution is over time
    """
    
    def __init__(self, df: pd.DataFrame):
        self.df = df.copy()
        self.wf = None
        self.aft = None
        self.fitted_params = None
    
    def fit_weibull(
        self,
        duration_col: str,
        event_col: str,
        confidence_interval: float = 0.95
    ) -> Dict[str, Any]:
        """
        Fit basic Weibull distribution to survival data
        
        Args:
            duration_col: Time duration column
            event_col: Event indicator column (1=event, 0=censored)
            confidence_interval: Confidence level
        """
        if not LIFELINES_AVAILABLE:
            return self._fit_weibull_scipy(duration_col, event_col)
        
        df = self.df.copy()
        
        wf = WeibullFitter(alpha=1 - confidence_interval)
        wf.fit(df[duration_col], event_observed=df[event_col])
        
        self.wf = wf
        
        lambda_ = wf.lambda_
        rho_ = wf.rho_
        
        beta = rho_
        eta = lambda_
        
        self.fitted_params = {"beta": beta, "eta": eta}
        
        timeline = np.linspace(0, df[duration_col].max() * 1.2, 100)
        
        survival_curve = []
        hazard_curve = []
        pdf_curve = []
        
        for t in timeline:
            if t == 0:
                s = 1.0
                h = 0.0
                f = 0.0
            else:
                s = np.exp(-np.power(t / eta, beta))
                h = (beta / eta) * np.power(t / eta, beta - 1)
                f = h * s
            
            survival_curve.append({"time": float(t), "survival": float(s)})
            hazard_curve.append({"time": float(t), "hazard": float(h)})
            pdf_curve.append({"time": float(t), "density": float(f)})
        
        median_survival = eta * np.power(np.log(2), 1 / beta)
        mean_survival = eta * np.math.gamma(1 + 1 / beta)
        
        quantiles = {}
        for p in [0.25, 0.5, 0.75, 0.9]:
            quantiles[f"p{int(p*100)}"] = float(eta * np.power(-np.log(1 - p), 1 / beta))
        
        return {
            "type": "weibull_fit",
            "parameters": {
                "beta_shape": float(beta),
                "eta_scale": float(eta),
                "lambda": float(lambda_),
                "rho": float(rho_)
            },
            "interpretation": {
                "hazard_type": self._interpret_beta(beta),
                "characteristic_life": float(eta),
                "median_survival": float(median_survival),
                "mean_survival": float(mean_survival)
            },
            "curves": {
                "survival": survival_curve,
                "hazard": hazard_curve,
                "pdf": pdf_curve
            },
            "quantiles": quantiles,
            "model_fit": {
                "n_observations": len(df),
                "n_events": int(df[event_col].sum()),
                "censoring_rate": float(1 - df[event_col].mean()),
                "confidence_interval": confidence_interval
            }
        }
    
    def _fit_weibull_scipy(
        self,
        duration_col: str,
        event_col: str
    ) -> Dict[str, Any]:
        """Fallback Weibull fitting using scipy"""
        df = self.df.copy()
        
        event_times = df[df[event_col] == 1][duration_col].values
        
        if len(event_times) < 2:
            return {"error": "Insufficient event data for Weibull fitting"}
        
        shape, loc, scale = weibull_min.fit(event_times, floc=0)
        
        beta = shape
        eta = scale
        
        self.fitted_params = {"beta": beta, "eta": eta}
        
        timeline = np.linspace(0.1, df[duration_col].max() * 1.2, 100)
        
        survival_curve = [{"time": float(t), "survival": float(weibull_min.sf(t, beta, scale=eta))} for t in timeline]
        hazard_curve = [{"time": float(t), "hazard": float(weibull_min.pdf(t, beta, scale=eta) / weibull_min.sf(t, beta, scale=eta))} for t in timeline]
        pdf_curve = [{"time": float(t), "density": float(weibull_min.pdf(t, beta, scale=eta))} for t in timeline]
        
        return {
            "type": "weibull_fit_scipy",
            "parameters": {
                "beta_shape": float(beta),
                "eta_scale": float(eta)
            },
            "interpretation": {
                "hazard_type": self._interpret_beta(beta),
                "characteristic_life": float(eta)
            },
            "curves": {
                "survival": survival_curve,
                "hazard": hazard_curve,
                "pdf": pdf_curve
            },
            "model_fit": {
                "n_observations": len(df),
                "n_events": int(df[event_col].sum())
            }
        }
    
    def _interpret_beta(self, beta: float) -> str:
        """Interpret the beta (shape) parameter"""
        if beta < 0.8:
            return "Infant Mortality (high early risk, decreasing over time)"
        elif beta < 1.2:
            return "Constant Risk (random events, no time dependency)"
        elif beta < 2.0:
            return "Early Wear-Out (gradually increasing risk)"
        else:
            return "Wear-Out (risk increases significantly over time)"
    
    def fit_weibull_aft(
        self,
        duration_col: str,
        event_col: str,
        covariate_cols: Optional[List[str]] = None,
        penalizer: float = 0.01
    ) -> Dict[str, Any]:
        """
        Fit Weibull Accelerated Failure Time (AFT) Model
        
        This model estimates how covariates accelerate or decelerate the time to event.
        
        Args:
            duration_col: Time duration column
            event_col: Event indicator column
            covariate_cols: Feature columns
            penalizer: L2 regularization
        """
        if not LIFELINES_AVAILABLE:
            return {"error": "lifelines library required for AFT model"}
        
        df = self.df.copy()
        
        if covariate_cols is None:
            numeric_cols = df.select_dtypes(include=[np.number]).columns.tolist()
            covariate_cols = [c for c in numeric_cols if c not in [duration_col, event_col]]
        
        model_df = df[[duration_col, event_col] + covariate_cols].dropna()
        
        aft = WeibullAFTFitter(penalizer=penalizer)
        aft.fit(model_df, duration_col=duration_col, event_col=event_col)
        
        self.aft = aft
        
        summary = aft.summary
        
        coefficients = []
        for idx, row in summary.iterrows():
            param_name = idx[0] if isinstance(idx, tuple) else str(idx)
            covar_name = idx[1] if isinstance(idx, tuple) else str(idx)
            
            coefficients.append({
                "parameter": param_name,
                "covariate": covar_name,
                "coef": float(row['coef']),
                "exp_coef": float(row['exp(coef)']),
                "se_coef": float(row['se(coef)']),
                "z": float(row['z']),
                "p_value": float(row['p']),
                "ci_lower": float(row['coef lower 95%']),
                "ci_upper": float(row['coef upper 95%']),
                "significant": row['p'] < 0.05
            })
        
        acceleration_factors = []
        for c in coefficients:
            if c['parameter'] == 'lambda_' and c['covariate'] != 'Intercept':
                factor = c['exp_coef']
                interpretation = "accelerates event" if factor < 1 else "decelerates event"
                acceleration_factors.append({
                    "covariate": c['covariate'],
                    "acceleration_factor": factor,
                    "interpretation": interpretation,
                    "significant": c['significant']
                })
        
        return {
            "type": "weibull_aft",
            "coefficients": coefficients,
            "acceleration_factors": acceleration_factors,
            "model_fit": {
                "concordance_index": float(aft.concordance_index_),
                "log_likelihood": float(aft.log_likelihood_),
                "aic": float(aft.AIC_),
                "n_observations": len(model_df),
                "n_events": int(model_df[event_col].sum())
            },
            "summary": {
                "analysis_type": "Weibull Accelerated Failure Time Model",
                "covariates": covariate_cols,
                "significant_factors": [c["covariate"] for c in coefficients if c["significant"] and c["covariate"] != "Intercept"],
                "risk_accelerators": [af["covariate"] for af in acceleration_factors if af["acceleration_factor"] < 1 and af["significant"]],
                "risk_decelerators": [af["covariate"] for af in acceleration_factors if af["acceleration_factor"] > 1 and af["significant"]]
            }
        }
    
    def predict_time_to_event(
        self,
        customer_data: pd.DataFrame,
        percentiles: List[float] = [0.25, 0.5, 0.75, 0.9]
    ) -> Dict[str, Any]:
        """
        Predict time-to-event for new customers
        
        Args:
            customer_data: DataFrame with customer features
            percentiles: Percentiles to predict
        """
        if self.aft is None:
            return {"error": "AFT model not fitted. Run fit_weibull_aft first."}
        
        predictions = []
        
        for i, row in customer_data.iterrows():
            customer_pred = {
                "customer_index": int(i) if isinstance(i, (int, np.integer)) else str(i),
                "percentile_predictions": {}
            }
            
            for p in percentiles:
                try:
                    pred = self.aft.predict_percentile(customer_data.loc[[i]], p=p)
                    customer_pred["percentile_predictions"][f"p{int(p*100)}"] = float(pred.values[0])
                except:
                    customer_pred["percentile_predictions"][f"p{int(p*100)}"] = None
            
            try:
                median = self.aft.predict_median(customer_data.loc[[i]])
                customer_pred["median_time"] = float(median.values[0])
            except:
                customer_pred["median_time"] = None
            
            try:
                expectation = self.aft.predict_expectation(customer_data.loc[[i]])
                customer_pred["expected_time"] = float(expectation.values[0])
            except:
                customer_pred["expected_time"] = None
            
            predictions.append(customer_pred)
        
        return {
            "type": "time_to_event_prediction",
            "predictions": predictions,
            "percentiles": percentiles
        }
    
    def customer_survival_curves(
        self,
        customer_data: pd.DataFrame,
        max_time: Optional[float] = None
    ) -> Dict[str, Any]:
        """
        Generate individual survival curves for customers
        
        Args:
            customer_data: DataFrame with customer features
            max_time: Maximum time for curve generation
        """
        if self.aft is None:
            return {"error": "AFT model not fitted. Run fit_weibull_aft first."}
        
        if max_time is None:
            max_time = 365
        
        timeline = np.linspace(0.1, max_time, 50)
        
        customer_curves = []
        
        for i, row in customer_data.iterrows():
            try:
                survival_func = self.aft.predict_survival_function(customer_data.loc[[i]], times=timeline)
                
                curve_data = []
                for t in timeline:
                    curve_data.append({
                        "time": float(t),
                        "survival": float(survival_func.loc[t, i])
                    })
                
                cumulative_hazard = self.aft.predict_cumulative_hazard(customer_data.loc[[i]], times=timeline)
                hazard_data = []
                for j, t in enumerate(timeline):
                    ch = cumulative_hazard.loc[t, i]
                    h = np.gradient(cumulative_hazard[i].values)[j] if j > 0 else 0
                    hazard_data.append({
                        "time": float(t),
                        "cumulative_hazard": float(ch),
                        "hazard_rate": float(max(0, h))
                    })
                
                customer_curves.append({
                    "customer_index": int(i) if isinstance(i, (int, np.integer)) else str(i),
                    "survival_curve": curve_data,
                    "hazard_curve": hazard_data
                })
            except Exception as e:
                customer_curves.append({
                    "customer_index": int(i) if isinstance(i, (int, np.integer)) else str(i),
                    "error": str(e)
                })
        
        return {
            "type": "customer_survival_curves",
            "customers": customer_curves,
            "timeline": timeline.tolist(),
            "max_time": max_time
        }
    
    def next_purchase_probability(
        self,
        customer_data: pd.DataFrame,
        time_windows: List[Tuple[float, float]] = [(0, 30), (0, 60), (0, 90), (30, 60), (60, 90)]
    ) -> Dict[str, Any]:
        """
        Calculate probability of next purchase within time windows
        
        Args:
            customer_data: DataFrame with customer features
            time_windows: List of (start, end) time windows in days
        """
        if self.aft is None and self.wf is None:
            return {"error": "Model not fitted. Run fit_weibull or fit_weibull_aft first."}
        
        predictions = []
        
        if self.aft is not None:
            for i, row in customer_data.iterrows():
                customer_pred = {
                    "customer_index": int(i) if isinstance(i, (int, np.integer)) else str(i),
                    "probabilities": {}
                }
                
                for start, end in time_windows:
                    try:
                        sf_start = self.aft.predict_survival_function(customer_data.loc[[i]], times=[max(0.1, start)]).values[0][0]
                        sf_end = self.aft.predict_survival_function(customer_data.loc[[i]], times=[end]).values[0][0]
                        
                        prob = 1 - sf_end
                        if start > 0:
                            prob = (sf_start - sf_end) / sf_start
                        
                        customer_pred["probabilities"][f"{int(start)}-{int(end)}_days"] = float(prob)
                    except:
                        customer_pred["probabilities"][f"{int(start)}-{int(end)}_days"] = None
                
                predictions.append(customer_pred)
        else:
            beta = self.fitted_params["beta"]
            eta = self.fitted_params["eta"]
            
            for start, end in time_windows:
                sf_start = np.exp(-np.power(max(0.1, start) / eta, beta))
                sf_end = np.exp(-np.power(end / eta, beta))
                
                prob = 1 - sf_end
                if start > 0:
                    prob = (sf_start - sf_end) / sf_start
                
                predictions.append({
                    "time_window": f"{int(start)}-{int(end)}_days",
                    "probability": float(prob)
                })
        
        return {
            "type": "next_purchase_probability",
            "predictions": predictions,
            "time_windows": [f"{int(s)}-{int(e)}_days" for s, e in time_windows]
        }
