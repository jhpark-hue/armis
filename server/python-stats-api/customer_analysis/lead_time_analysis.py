import pandas as pd
import numpy as np
from typing import Dict, Any


class LeadTimeAnalyzer:
    def __init__(self, df: pd.DataFrame):
        self.df = df
    
    def analyze_lead_time(self) -> Dict[str, Any]:
        if 'lead_time' not in self.df.columns:
            return {"error": "lead_time column not found"}
        
        return {
            "distribution": self.get_distribution(),
            "peak_windows": self.get_peak_windows(),
            "by_route": self.analyze_by_route(),
            "by_age": self.analyze_by_age(),
            "anomalies": self.detect_anomalies(),
            "recommendations": self.generate_recommendations(),
        }
    
    def get_distribution(self) -> Dict[str, Any]:
        lead_times = self.df['lead_time'].dropna()
        
        if len(lead_times) == 0:
            return {
                "mean": 0.0,
                "median": 0.0,
                "std": 0.0,
                "min": 0.0,
                "max": 0.0,
                "p10": 0.0,
                "p25": 0.0,
                "p50": 0.0,
                "p75": 0.0,
                "p90": 0.0,
            }
        
        percentiles = np.percentile(lead_times, [10, 25, 50, 75, 90])
        
        mean_val = lead_times.mean()
        median_val = lead_times.median()
        std_val = lead_times.std()
        min_val = lead_times.min()
        max_val = lead_times.max()
        
        return {
            "mean": float(mean_val) if not pd.isna(mean_val) else 0.0,
            "median": float(median_val) if not pd.isna(median_val) else 0.0,
            "std": float(std_val) if not pd.isna(std_val) else 0.0,
            "min": float(min_val) if not pd.isna(min_val) else 0.0,
            "max": float(max_val) if not pd.isna(max_val) else 0.0,
            "p10": float(percentiles[0]),
            "p25": float(percentiles[1]),
            "p50": float(percentiles[2]),
            "p75": float(percentiles[3]),
            "p90": float(percentiles[4]),
        }
    
    def get_peak_windows(self) -> Dict[str, Any]:
        if 'booking_window' not in self.df.columns:
            return {"error": "booking_window not engineered"}
        
        window_counts = self.df['booking_window'].value_counts().to_dict()
        
        result = {}
        total = len(self.df) if len(self.df) > 0 else 1
        for window, count in window_counts.items():
            result[str(window)] = {
                "count": int(count),
                "percentage": float(count / total * 100),
            }
        
        return result
    
    def analyze_by_route(self) -> Dict[str, Any]:
        if 'route' not in self.df.columns:
            return {"error": "route column not found"}
        
        route_lead = self.df.groupby('route')['lead_time'].agg(['mean', 'median', 'std']).round(2)
        
        result = {}
        for route in route_lead.index:
            mean_val = route_lead.loc[route, 'mean']
            median_val = route_lead.loc[route, 'median']
            std_val = route_lead.loc[route, 'std']
            
            result[str(route)] = {
                "avg_lead_time": float(mean_val) if not pd.isna(mean_val) else 0.0,
                "median_lead_time": float(median_val) if not pd.isna(median_val) else 0.0,
                "std_lead_time": float(std_val) if not pd.isna(std_val) else 0.0,
            }
        
        return result
    
    def analyze_by_age(self) -> Dict[str, Any]:
        if 'age_group' not in self.df.columns:
            return {"error": "age_group column not found"}
        
        age_lead = self.df.groupby('age_group')['lead_time'].agg(['mean', 'median']).round(2)
        
        result = {}
        for age in age_lead.index:
            mean_val = age_lead.loc[age, 'mean']
            median_val = age_lead.loc[age, 'median']
            
            result[str(age)] = {
                "avg_lead_time": float(mean_val) if not pd.isna(mean_val) else 0.0,
                "median_lead_time": float(median_val) if not pd.isna(median_val) else 0.0,
            }
        
        return result
    
    def detect_anomalies(self) -> Dict[str, Any]:
        lead_times = self.df['lead_time'].dropna()
        
        if len(lead_times) == 0:
            return {
                "anomaly_count": 0,
                "anomaly_rate": 0.0,
                "lower_threshold": 0.0,
                "upper_threshold": 0.0,
                "same_day_bookings": 0,
                "advance_bookings": 0,
            }
        
        Q1 = lead_times.quantile(0.25)
        Q3 = lead_times.quantile(0.75)
        IQR = Q3 - Q1
        
        lower_bound = Q1 - 1.5 * IQR
        upper_bound = Q3 + 1.5 * IQR
        
        anomalies = self.df[(self.df['lead_time'] < lower_bound) | (self.df['lead_time'] > upper_bound)]
        
        total = len(self.df) if len(self.df) > 0 else 1
        
        return {
            "anomaly_count": int(len(anomalies)),
            "anomaly_rate": float(len(anomalies) / total * 100),
            "lower_threshold": float(lower_bound) if not pd.isna(lower_bound) else 0.0,
            "upper_threshold": float(upper_bound) if not pd.isna(upper_bound) else 0.0,
            "same_day_bookings": int((self.df['lead_time'] == 0).sum()),
            "advance_bookings": int((self.df['lead_time'] > 30).sum()),
        }
    
    def generate_recommendations(self) -> Dict[str, Any]:
        if len(self.df) == 0:
            return {
                "recommendations": [],
                "insights": {
                    "same_day_rate": 0.0,
                    "advance_rate": 0.0,
                    "avg_lead_time": 0.0,
                }
            }
        
        avg_lead = self.df['lead_time'].mean()
        avg_lead = float(avg_lead) if not pd.isna(avg_lead) else 0.0
        
        total = len(self.df)
        same_day_rate = (self.df['lead_time'] == 0).sum() / total * 100
        advance_rate = (self.df['lead_time'] > 14).sum() / total * 100
        
        recommendations = []
        
        if same_day_rate > 30:
            recommendations.append({
                "type": "high_same_day_rate",
                "message": f"당일 예약 비율이 {same_day_rate:.1f}%로 높습니다. 사전 예약 할인 프로모션을 고려하세요.",
                "priority": "high"
            })
        
        if advance_rate > 40:
            recommendations.append({
                "type": "high_advance_rate",
                "message": f"2주 이상 사전 예약이 {advance_rate:.1f}%입니다. 얼리버드 혜택을 강화하세요.",
                "priority": "medium"
            })
        
        if avg_lead > 10:
            recommendations.append({
                "type": "good_planning",
                "message": f"평균 예약 리드타임이 {avg_lead:.1f}일로 양호합니다.",
                "priority": "info"
            })
        
        return {
            "recommendations": recommendations,
            "insights": {
                "same_day_rate": float(same_day_rate),
                "advance_rate": float(advance_rate),
                "avg_lead_time": avg_lead,
            }
        }
