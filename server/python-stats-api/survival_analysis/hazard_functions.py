"""
Hazard Function Calculator
Implements various hazard rate calculations for customer analytics
"""

import pandas as pd
import numpy as np
from typing import Dict, List, Any, Optional
from scipy.stats import weibull_min


class HazardFunctionCalculator:
    """
    Calculate and visualize hazard functions for customer time-to-event analysis
    
    The hazard function h(t) represents the instantaneous rate of event occurrence
    at time t, given survival up to time t.
    
    h(t) = f(t) / S(t)
    
    where f(t) is the PDF and S(t) is the survival function.
    """
    
    def __init__(self, beta: float, eta: float):
        """
        Initialize with Weibull parameters
        
        Args:
            beta: Shape parameter
            eta: Scale parameter (characteristic life)
        """
        self.beta = beta
        self.eta = eta
    
    def hazard_rate(self, t: float) -> float:
        """
        Calculate hazard rate at time t
        
        For Weibull: h(t) = (beta/eta) * (t/eta)^(beta-1)
        """
        if t <= 0:
            return 0.0
        return (self.beta / self.eta) * np.power(t / self.eta, self.beta - 1)
    
    def cumulative_hazard(self, t: float) -> float:
        """
        Calculate cumulative hazard H(t)
        
        For Weibull: H(t) = (t/eta)^beta
        """
        if t <= 0:
            return 0.0
        return np.power(t / self.eta, self.beta)
    
    def survival_probability(self, t: float) -> float:
        """
        Calculate survival probability S(t)
        
        S(t) = exp(-H(t)) = exp(-(t/eta)^beta)
        """
        return np.exp(-self.cumulative_hazard(t))
    
    def event_probability(self, t_start: float, t_end: float) -> float:
        """
        Calculate probability of event between t_start and t_end
        given survival to t_start
        
        P(t_start < T <= t_end | T > t_start) = (S(t_start) - S(t_end)) / S(t_start)
        """
        if t_start <= 0:
            return 1 - self.survival_probability(t_end)
        
        s_start = self.survival_probability(t_start)
        s_end = self.survival_probability(t_end)
        
        if s_start == 0:
            return 1.0
        
        return (s_start - s_end) / s_start
    
    def approximate_event_probability(self, t: float, delta: float = 1.0) -> float:
        """
        Approximate probability of event in next delta time units
        
        P(event in [t, t+delta]) approximately = 1 - exp(-h(t) * delta)
        """
        h = self.hazard_rate(t)
        return 1 - np.exp(-h * delta)
    
    def generate_curves(
        self,
        max_time: float = 365,
        n_points: int = 100
    ) -> Dict[str, List[Dict[str, float]]]:
        """
        Generate all survival analysis curves
        
        Returns PDF, CDF, Survival, Hazard, and Cumulative Hazard curves
        """
        timeline = np.linspace(0.1, max_time, n_points)
        
        curves = {
            "pdf": [],
            "cdf": [],
            "survival": [],
            "hazard": [],
            "cumulative_hazard": []
        }
        
        for t in timeline:
            s = self.survival_probability(t)
            h = self.hazard_rate(t)
            ch = self.cumulative_hazard(t)
            f = h * s
            F = 1 - s
            
            curves["pdf"].append({"time": float(t), "value": float(f)})
            curves["cdf"].append({"time": float(t), "value": float(F)})
            curves["survival"].append({"time": float(t), "value": float(s)})
            curves["hazard"].append({"time": float(t), "value": float(h)})
            curves["cumulative_hazard"].append({"time": float(t), "value": float(ch)})
        
        return curves
    
    def risk_assessment(
        self,
        current_time: float,
        forecast_periods: List[int] = [7, 14, 30, 60, 90]
    ) -> Dict[str, Any]:
        """
        Assess risk at current time with forecasts
        
        Args:
            current_time: Days since last event (or tenure)
            forecast_periods: Days ahead to forecast
        """
        current_survival = self.survival_probability(current_time)
        current_hazard = self.hazard_rate(current_time)
        
        forecasts = []
        for days in forecast_periods:
            future_time = current_time + days
            prob = self.event_probability(current_time, future_time)
            forecasts.append({
                "days_ahead": days,
                "event_probability": float(prob),
                "survival_probability": float(self.survival_probability(future_time)),
                "risk_level": self._classify_risk(prob)
            })
        
        return {
            "current_state": {
                "time": float(current_time),
                "survival_probability": float(current_survival),
                "hazard_rate": float(current_hazard),
                "risk_level": self._classify_risk(1 - current_survival)
            },
            "forecasts": forecasts,
            "interpretation": self._interpret_hazard_trend()
        }
    
    def _classify_risk(self, probability: float) -> str:
        """Classify risk level based on probability"""
        if probability < 0.1:
            return "Very Low"
        elif probability < 0.25:
            return "Low"
        elif probability < 0.5:
            return "Medium"
        elif probability < 0.75:
            return "High"
        else:
            return "Critical"
    
    def _interpret_hazard_trend(self) -> str:
        """Interpret the hazard trend based on beta"""
        if self.beta < 0.8:
            return "Risk decreases over time (early failures expected)"
        elif self.beta < 1.2:
            return "Risk is constant over time (random events)"
        elif self.beta < 2.0:
            return "Risk gradually increases over time"
        else:
            return "Risk increases rapidly over time (wear-out pattern)"
    
    def batch_risk_scores(
        self,
        customers_df: pd.DataFrame,
        time_col: str,
        forecast_days: int = 30
    ) -> pd.DataFrame:
        """
        Calculate risk scores for a batch of customers
        
        Args:
            customers_df: DataFrame with customer data
            time_col: Column containing time since last event
            forecast_days: Days ahead to forecast
        """
        df = customers_df.copy()
        
        df['current_survival'] = df[time_col].apply(self.survival_probability)
        df['current_hazard'] = df[time_col].apply(self.hazard_rate)
        
        df['event_prob_next_period'] = df[time_col].apply(
            lambda t: self.event_probability(t, t + forecast_days)
        )
        
        df['risk_score'] = df['event_prob_next_period']
        df['risk_level'] = df['risk_score'].apply(self._classify_risk)
        
        return df
    
    @staticmethod
    def compare_segments(
        segments: Dict[str, Dict[str, float]],
        max_time: float = 365,
        n_points: int = 50
    ) -> Dict[str, Any]:
        """
        Compare survival curves across customer segments
        
        Args:
            segments: Dict of segment_name -> {"beta": float, "eta": float}
            max_time: Maximum time for curves
            n_points: Number of points per curve
        """
        timeline = np.linspace(0.1, max_time, n_points)
        
        comparison = {
            "survival_curves": {},
            "hazard_curves": {},
            "median_survival": {},
            "mean_survival": {}
        }
        
        for name, params in segments.items():
            calc = HazardFunctionCalculator(params["beta"], params["eta"])
            
            survival_curve = []
            hazard_curve = []
            
            for t in timeline:
                survival_curve.append({
                    "time": float(t),
                    "value": float(calc.survival_probability(t))
                })
                hazard_curve.append({
                    "time": float(t),
                    "value": float(calc.hazard_rate(t))
                })
            
            comparison["survival_curves"][name] = survival_curve
            comparison["hazard_curves"][name] = hazard_curve
            
            median = params["eta"] * np.power(np.log(2), 1 / params["beta"])
            comparison["median_survival"][name] = float(median)
            
            try:
                mean = params["eta"] * np.math.gamma(1 + 1 / params["beta"])
                comparison["mean_survival"][name] = float(mean)
            except:
                comparison["mean_survival"][name] = None
        
        return comparison


class CustomerTransitionAnalyzer:
    """
    Analyze customer transitions between states/segments over time
    """
    
    def __init__(self, df: pd.DataFrame):
        self.df = df.copy()
    
    def segment_migration_matrix(
        self,
        customer_col: str,
        segment_col: str,
        period_col: str,
        from_period: Any,
        to_period: Any
    ) -> Dict[str, Any]:
        """
        Calculate segment migration matrix between two periods
        
        Args:
            customer_col: Customer ID column
            segment_col: Segment column
            period_col: Time period column
            from_period: Starting period
            to_period: Ending period
        """
        df = self.df.copy()
        
        df_from = df[df[period_col] == from_period][[customer_col, segment_col]].copy()
        df_from.columns = [customer_col, 'from_segment']
        
        df_to = df[df[period_col] == to_period][[customer_col, segment_col]].copy()
        df_to.columns = [customer_col, 'to_segment']
        
        merged = df_from.merge(df_to, on=customer_col, how='outer')
        
        merged['from_segment'] = merged['from_segment'].fillna('New')
        merged['to_segment'] = merged['to_segment'].fillna('Churned')
        
        migration_matrix = pd.crosstab(
            merged['from_segment'],
            merged['to_segment'],
            margins=True
        )
        
        migration_pct = pd.crosstab(
            merged['from_segment'],
            merged['to_segment'],
            normalize='index'
        ) * 100
        
        transitions = []
        for from_seg in merged['from_segment'].unique():
            for to_seg in merged['to_segment'].unique():
                count = len(merged[(merged['from_segment'] == from_seg) & (merged['to_segment'] == to_seg)])
                if count > 0:
                    transitions.append({
                        "from_segment": str(from_seg),
                        "to_segment": str(to_seg),
                        "count": count,
                        "percentage": float(migration_pct.loc[from_seg, to_seg]) if from_seg in migration_pct.index and to_seg in migration_pct.columns else 0
                    })
        
        retention = {}
        for seg in merged['from_segment'].unique():
            if seg != 'New':
                same_seg = len(merged[(merged['from_segment'] == seg) & (merged['to_segment'] == seg)])
                total = len(merged[merged['from_segment'] == seg])
                retention[str(seg)] = float(same_seg / total * 100) if total > 0 else 0
        
        upgraded = []
        downgraded = []
        
        segment_order = {'Low': 0, 'Medium': 1, 'High': 2, 'Critical': 3, 'VIP': 4}
        
        for _, row in merged.iterrows():
            from_order = segment_order.get(row['from_segment'], -1)
            to_order = segment_order.get(row['to_segment'], -1)
            
            if from_order >= 0 and to_order >= 0:
                if to_order > from_order:
                    upgraded.append(row[customer_col])
                elif to_order < from_order:
                    downgraded.append(row[customer_col])
        
        return {
            "type": "segment_migration",
            "periods": {
                "from": str(from_period),
                "to": str(to_period)
            },
            "migration_matrix": migration_matrix.to_dict(),
            "migration_percentages": migration_pct.to_dict(),
            "transitions": transitions,
            "retention_rates": retention,
            "summary": {
                "total_customers_start": len(df_from),
                "total_customers_end": len(df_to),
                "new_customers": int(len(merged[merged['from_segment'] == 'New'])),
                "churned_customers": int(len(merged[merged['to_segment'] == 'Churned'])),
                "upgraded_customers": len(upgraded),
                "downgraded_customers": len(downgraded),
                "stable_customers": int(len(merged[merged['from_segment'] == merged['to_segment']]))
            }
        }
    
    def customer_journey_analysis(
        self,
        customer_col: str,
        segment_col: str,
        period_col: str
    ) -> Dict[str, Any]:
        """
        Analyze customer journeys through segments over time
        """
        df = self.df.copy()
        
        df_sorted = df.sort_values([customer_col, period_col])
        
        journeys = df_sorted.groupby(customer_col).agg({
            segment_col: lambda x: ' -> '.join(x.astype(str)),
            period_col: ['first', 'last', 'count']
        })
        
        journeys.columns = ['journey', 'first_period', 'last_period', 'n_periods']
        journeys = journeys.reset_index()
        
        journey_counts = journeys['journey'].value_counts().head(20)
        
        journey_lengths = journeys['n_periods'].value_counts().sort_index()
        
        first_segments = df_sorted.groupby(customer_col)[segment_col].first().value_counts()
        last_segments = df_sorted.groupby(customer_col)[segment_col].last().value_counts()
        
        return {
            "type": "customer_journey",
            "top_journeys": [
                {"journey": str(j), "count": int(c)}
                for j, c in journey_counts.items()
            ],
            "journey_length_distribution": {
                str(k): int(v) for k, v in journey_lengths.items()
            },
            "first_segment_distribution": {
                str(k): int(v) for k, v in first_segments.items()
            },
            "last_segment_distribution": {
                str(k): int(v) for k, v in last_segments.items()
            },
            "summary": {
                "total_customers": len(journeys),
                "unique_journeys": len(journey_counts),
                "avg_journey_length": float(journeys['n_periods'].mean()),
                "max_journey_length": int(journeys['n_periods'].max())
            }
        }
