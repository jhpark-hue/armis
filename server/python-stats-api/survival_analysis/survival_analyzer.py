"""
Survival Analysis Core Module
Kaplan-Meier, Cox Proportional Hazards, and general survival analysis
"""

import pandas as pd
import numpy as np
from typing import Dict, List, Any, Optional, Tuple
from datetime import datetime

try:
    from lifelines import KaplanMeierFitter, CoxPHFitter
    from lifelines.utils import median_survival_times
    LIFELINES_AVAILABLE = True
except ImportError:
    LIFELINES_AVAILABLE = False


class SurvivalAnalyzer:
    """Customer Time-to-Event Survival Analyzer"""
    
    def __init__(self, df: pd.DataFrame):
        self.df = df.copy()
        self.kmf = None
        self.cph = None
        
    def prepare_survival_data(
        self,
        customer_col: str,
        event_date_col: str,
        event_col: str,
        reference_date: Optional[str] = None,
        time_unit: str = 'days'
    ) -> pd.DataFrame:
        """
        Prepare data for survival analysis
        
        Args:
            customer_col: Customer ID column
            event_date_col: Event date column (purchase, login, etc.)
            event_col: Event indicator column (1=event occurred, 0=censored)
            reference_date: Reference date for time calculation
            time_unit: 'days', 'weeks', 'months'
        """
        df = self.df.copy()
        
        if reference_date is None:
            reference_date = datetime.now().strftime('%Y-%m-%d')
        
        ref_date = pd.to_datetime(reference_date)
        df[event_date_col] = pd.to_datetime(df[event_date_col])
        
        df['duration'] = (ref_date - df[event_date_col]).dt.days
        
        if time_unit == 'weeks':
            df['duration'] = df['duration'] / 7
        elif time_unit == 'months':
            df['duration'] = df['duration'] / 30.44
        
        df['duration'] = df['duration'].clip(lower=1)
        
        if event_col not in df.columns:
            df['event'] = 1
        else:
            df['event'] = df[event_col].astype(int)
        
        self.prepared_df = df
        return df
    
    def kaplan_meier_analysis(
        self,
        duration_col: str = 'duration',
        event_col: str = 'event',
        group_col: Optional[str] = None,
        confidence_interval: float = 0.95,
        timeline: Optional[List[float]] = None
    ) -> Dict[str, Any]:
        """
        Kaplan-Meier Survival Analysis
        
        Args:
            duration_col: Time duration column
            event_col: Event indicator column
            group_col: Optional grouping column for comparison
            confidence_interval: Confidence level for intervals
            timeline: Custom timeline points
        """
        if not LIFELINES_AVAILABLE:
            return {"error": "lifelines library not available"}
        
        df = self.prepared_df if hasattr(self, 'prepared_df') else self.df
        
        results = {
            "type": "kaplan_meier",
            "groups": {},
            "summary": {}
        }
        
        if group_col and group_col in df.columns:
            groups = df[group_col].unique()
            
            for group in groups:
                group_df = df[df[group_col] == group]
                kmf = KaplanMeierFitter(alpha=1 - confidence_interval)
                kmf.fit(
                    group_df[duration_col],
                    event_observed=group_df[event_col],
                    label=str(group),
                    timeline=timeline
                )
                
                survival_curve = kmf.survival_function_.reset_index()
                survival_curve.columns = ['time', 'survival_probability']
                
                ci_lower = kmf.confidence_interval_survival_function_.iloc[:, 0].values.tolist()
                ci_upper = kmf.confidence_interval_survival_function_.iloc[:, 1].values.tolist()
                
                results["groups"][str(group)] = {
                    "survival_curve": survival_curve.to_dict(orient='records'),
                    "median_survival": float(kmf.median_survival_time_) if not np.isnan(kmf.median_survival_time_) else None,
                    "ci_lower": ci_lower,
                    "ci_upper": ci_upper,
                    "n_observations": len(group_df),
                    "n_events": int(group_df[event_col].sum())
                }
        else:
            kmf = KaplanMeierFitter(alpha=1 - confidence_interval)
            kmf.fit(
                df[duration_col],
                event_observed=df[event_col],
                label="Overall",
                timeline=timeline
            )
            
            self.kmf = kmf
            
            survival_curve = kmf.survival_function_.reset_index()
            survival_curve.columns = ['time', 'survival_probability']
            
            ci_lower = kmf.confidence_interval_survival_function_.iloc[:, 0].values.tolist()
            ci_upper = kmf.confidence_interval_survival_function_.iloc[:, 1].values.tolist()
            
            results["groups"]["overall"] = {
                "survival_curve": survival_curve.to_dict(orient='records'),
                "median_survival": float(kmf.median_survival_time_) if not np.isnan(kmf.median_survival_time_) else None,
                "ci_lower": ci_lower,
                "ci_upper": ci_upper,
                "n_observations": len(df),
                "n_events": int(df[event_col].sum())
            }
        
        results["summary"] = {
            "analysis_type": "Kaplan-Meier Survival Analysis",
            "total_observations": len(df),
            "total_events": int(df[event_col].sum()),
            "censoring_rate": float(1 - df[event_col].mean()),
            "max_duration": float(df[duration_col].max()),
            "mean_duration": float(df[duration_col].mean())
        }
        
        return results
    
    def cox_proportional_hazards(
        self,
        duration_col: str = 'duration',
        event_col: str = 'event',
        covariate_cols: Optional[List[str]] = None,
        penalizer: float = 0.1
    ) -> Dict[str, Any]:
        """
        Cox Proportional Hazards Model
        
        Args:
            duration_col: Time duration column
            event_col: Event indicator column  
            covariate_cols: Feature columns for the model
            penalizer: L2 regularization strength
        """
        if not LIFELINES_AVAILABLE:
            return {"error": "lifelines library not available"}
        
        df = self.prepared_df if hasattr(self, 'prepared_df') else self.df
        
        if covariate_cols is None:
            numeric_cols = df.select_dtypes(include=[np.number]).columns.tolist()
            covariate_cols = [c for c in numeric_cols if c not in [duration_col, event_col]]
        
        model_df = df[[duration_col, event_col] + covariate_cols].dropna()
        
        cph = CoxPHFitter(penalizer=penalizer)
        cph.fit(model_df, duration_col=duration_col, event_col=event_col)
        
        self.cph = cph
        
        summary = cph.summary
        
        coefficients = []
        for idx, row in summary.iterrows():
            coefficients.append({
                "covariate": str(idx),
                "coef": float(row['coef']),
                "exp_coef": float(row['exp(coef)']),
                "se_coef": float(row['se(coef)']),
                "z": float(row['z']),
                "p_value": float(row['p']),
                "ci_lower": float(row['coef lower 95%']),
                "ci_upper": float(row['coef upper 95%']),
                "significant": row['p'] < 0.05
            })
        
        baseline_survival = cph.baseline_survival_.reset_index()
        baseline_survival.columns = ['time', 'baseline_survival']
        
        baseline_hazard = cph.baseline_hazard_.reset_index()
        baseline_hazard.columns = ['time', 'baseline_hazard']
        
        return {
            "type": "cox_proportional_hazards",
            "coefficients": coefficients,
            "baseline_survival": baseline_survival.to_dict(orient='records'),
            "baseline_hazard": baseline_hazard.to_dict(orient='records'),
            "model_fit": {
                "concordance_index": float(cph.concordance_index_),
                "log_likelihood": float(cph.log_likelihood_),
                "aic": float(cph.AIC_partial_),
                "n_observations": len(model_df),
                "n_events": int(model_df[event_col].sum())
            },
            "summary": {
                "analysis_type": "Cox Proportional Hazards Model",
                "covariates": covariate_cols,
                "significant_factors": [c["covariate"] for c in coefficients if c["significant"]],
                "risk_factors": [c["covariate"] for c in coefficients if c["exp_coef"] > 1 and c["significant"]],
                "protective_factors": [c["covariate"] for c in coefficients if c["exp_coef"] < 1 and c["significant"]]
            }
        }
    
    def predict_survival_probability(
        self,
        customer_data: pd.DataFrame,
        times: List[float]
    ) -> Dict[str, Any]:
        """
        Predict survival probabilities for new customers
        
        Args:
            customer_data: DataFrame with customer features
            times: Time points to predict survival at
        """
        if self.cph is None:
            return {"error": "Cox model not fitted. Run cox_proportional_hazards first."}
        
        survival_probs = self.cph.predict_survival_function(customer_data, times=times)
        
        predictions = []
        for i, row in customer_data.iterrows():
            customer_pred = {
                "customer_index": int(i) if isinstance(i, (int, np.integer)) else str(i),
                "survival_probabilities": {}
            }
            for t in times:
                customer_pred["survival_probabilities"][str(t)] = float(survival_probs.loc[t, i])
            
            median_time = self.cph.predict_median(customer_data.loc[[i]])
            customer_pred["median_survival_time"] = float(median_time.values[0]) if not np.isnan(median_time.values[0]) else None
            
            predictions.append(customer_pred)
        
        return {
            "type": "survival_prediction",
            "predictions": predictions,
            "time_points": times
        }
    
    def customer_churn_risk_score(
        self,
        duration_col: str = 'duration',
        event_col: str = 'event',
        covariate_cols: Optional[List[str]] = None,
        risk_threshold: float = 0.5
    ) -> Dict[str, Any]:
        """
        Calculate churn risk scores for customers
        
        Args:
            duration_col: Time duration column
            event_col: Event indicator column
            covariate_cols: Feature columns
            risk_threshold: Threshold for high-risk classification
        """
        if self.cph is None:
            self.cox_proportional_hazards(duration_col, event_col, covariate_cols)
        
        df = self.prepared_df if hasattr(self, 'prepared_df') else self.df
        
        if covariate_cols is None:
            numeric_cols = df.select_dtypes(include=[np.number]).columns.tolist()
            covariate_cols = [c for c in numeric_cols if c not in [duration_col, event_col]]
        
        risk_scores = self.cph.predict_partial_hazard(df[covariate_cols])
        
        df_result = df.copy()
        df_result['risk_score'] = risk_scores.values
        
        min_score = df_result['risk_score'].min()
        max_score = df_result['risk_score'].max()
        df_result['normalized_risk'] = (df_result['risk_score'] - min_score) / (max_score - min_score)
        
        df_result['risk_category'] = pd.cut(
            df_result['normalized_risk'],
            bins=[0, 0.25, 0.5, 0.75, 1.0],
            labels=['Low', 'Medium', 'High', 'Critical']
        )
        
        risk_distribution = df_result['risk_category'].value_counts().to_dict()
        
        high_risk_customers = df_result[df_result['normalized_risk'] > risk_threshold].nlargest(20, 'risk_score')
        
        return {
            "type": "churn_risk_score",
            "risk_distribution": {str(k): int(v) for k, v in risk_distribution.items()},
            "high_risk_customers": high_risk_customers.to_dict(orient='records'),
            "statistics": {
                "mean_risk_score": float(df_result['normalized_risk'].mean()),
                "median_risk_score": float(df_result['normalized_risk'].median()),
                "high_risk_count": int((df_result['normalized_risk'] > risk_threshold).sum()),
                "high_risk_percentage": float((df_result['normalized_risk'] > risk_threshold).mean() * 100)
            },
            "summary": {
                "total_customers": len(df_result),
                "risk_threshold": risk_threshold,
                "categories": ["Low", "Medium", "High", "Critical"]
            }
        }
