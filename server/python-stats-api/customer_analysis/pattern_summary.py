import pandas as pd
import numpy as np
from typing import Dict, Any


class PatternAnalyzer:
    def __init__(self, df: pd.DataFrame):
        self.df = df
    
    def analyze_all_patterns(self) -> Dict[str, Any]:
        return {
            "route_patterns": self.analyze_by_route(),
            "age_patterns": self.analyze_by_age(),
            "weekday_patterns": self.analyze_by_weekday(),
            "class_patterns": self.analyze_by_class(),
            "station_patterns": self.analyze_stations(),
            "overall_summary": self.get_overall_summary(),
        }
    
    def analyze_by_route(self) -> Dict[str, Any]:
        if 'route' not in self.df.columns:
            return {"error": "route column not found"}
        
        route_stats = self.df.groupby('route').agg({
            'fare': ['mean', 'median', 'std', 'count'],
            'distance': 'mean',
            'lead_time': 'mean',
        }).round(2)
        
        result = {}
        for route in route_stats.index:
            fare_mean = route_stats.loc[route, ('fare', 'mean')]
            fare_median = route_stats.loc[route, ('fare', 'median')]
            fare_std = route_stats.loc[route, ('fare', 'std')]
            fare_count = route_stats.loc[route, ('fare', 'count')]
            dist_mean = route_stats.loc[route, ('distance', 'mean')]
            lead_mean = route_stats.loc[route, ('lead_time', 'mean')]
            
            result[str(route)] = {
                "avg_fare": float(fare_mean) if not pd.isna(fare_mean) else 0.0,
                "median_fare": float(fare_median) if not pd.isna(fare_median) else 0.0,
                "std_fare": float(fare_std) if not pd.isna(fare_std) else 0.0,
                "count": int(fare_count),
                "avg_distance": float(dist_mean) if not pd.isna(dist_mean) else 0.0,
                "avg_lead_time": float(lead_mean) if not pd.isna(lead_mean) else 0.0,
            }
        
        return result
    
    def analyze_by_age(self) -> Dict[str, Any]:
        if 'age_group' not in self.df.columns:
            return {"error": "age_group column not found"}
        
        age_stats = self.df.groupby('age_group').agg({
            'fare': ['mean', 'sum', 'count'],
        }).round(2)
        
        # 선호 클래스는 별도로 계산
        age_class_mode = self.df.groupby('age_group')['train_class'].apply(
            lambda x: x.mode()[0] if len(x.mode()) > 0 else '미상'
        )
        
        result = {}
        for age in age_stats.index:
            fare_mean = age_stats.loc[age, ('fare', 'mean')]
            fare_sum = age_stats.loc[age, ('fare', 'sum')]
            fare_count = age_stats.loc[age, ('fare', 'count')]
            preferred_class = age_class_mode.loc[age] if age in age_class_mode.index else '미상'
            
            result[str(age)] = {
                "avg_fare": float(fare_mean) if not pd.isna(fare_mean) else 0.0,
                "total_revenue": float(fare_sum) if not pd.isna(fare_sum) else 0.0,
                "count": int(fare_count),
                "preferred_class": str(preferred_class),
            }
        
        return result
    
    def analyze_by_weekday(self) -> Dict[str, Any]:
        if 'weekday' not in self.df.columns:
            return {"error": "weekday column not found"}
        
        weekday_stats = self.df.groupby('weekday').agg({
            'fare': ['mean', 'count'],
            'lead_time': 'mean',
        }).round(2)
        
        result = {}
        for day in weekday_stats.index:
            fare_mean = weekday_stats.loc[day, ('fare', 'mean')]
            fare_count = weekday_stats.loc[day, ('fare', 'count')]
            lead_mean = weekday_stats.loc[day, ('lead_time', 'mean')]
            
            result[str(day)] = {
                "avg_fare": float(fare_mean) if not pd.isna(fare_mean) else 0.0,
                "count": int(fare_count),
                "avg_lead_time": float(lead_mean) if not pd.isna(lead_mean) else 0.0,
            }
        
        if 'is_weekend' in self.df.columns:
            weekend_stats = self.df.groupby('is_weekend')['fare'].agg(['mean', 'count']).round(2)
            weekday_mean = weekend_stats.loc[0, 'mean'] if 0 in weekend_stats.index else None
            weekend_mean = weekend_stats.loc[1, 'mean'] if 1 in weekend_stats.index else None
            weekday_count = weekend_stats.loc[0, 'count'] if 0 in weekend_stats.index else None
            weekend_count = weekend_stats.loc[1, 'count'] if 1 in weekend_stats.index else None
            
            result['weekend_comparison'] = {
                "weekday_avg": float(weekday_mean) if weekday_mean is not None and not pd.isna(weekday_mean) else 0.0,
                "weekend_avg": float(weekend_mean) if weekend_mean is not None and not pd.isna(weekend_mean) else 0.0,
                "weekday_count": int(weekday_count) if weekday_count is not None else 0,
                "weekend_count": int(weekend_count) if weekend_count is not None else 0,
            }
        
        return result
    
    def analyze_by_class(self) -> Dict[str, Any]:
        if 'train_class' not in self.df.columns:
            return {"error": "train_class column not found"}
        
        class_stats = self.df.groupby('train_class').agg({
            'fare': ['mean', 'count'],
            'distance': 'mean',
        }).round(2)
        
        result = {}
        for train_class in class_stats.index:
            fare_mean = class_stats.loc[train_class, ('fare', 'mean')]
            fare_count = class_stats.loc[train_class, ('fare', 'count')]
            dist_mean = class_stats.loc[train_class, ('distance', 'mean')]
            
            result[str(train_class)] = {
                "avg_fare": float(fare_mean) if not pd.isna(fare_mean) else 0.0,
                "count": int(fare_count),
                "avg_distance": float(dist_mean) if not pd.isna(dist_mean) else 0.0,
            }
        
        return result
    
    def analyze_stations(self) -> Dict[str, Any]:
        result = {}
        
        if 'departure_station' in self.df.columns:
            dep_stats = self.df['departure_station'].value_counts().head(10)
            result['top_departure'] = {
                station: int(count) for station, count in dep_stats.items()
            }
        
        if 'arrival_station' in self.df.columns:
            arr_stats = self.df['arrival_station'].value_counts().head(10)
            result['top_arrival'] = {
                station: int(count) for station, count in arr_stats.items()
            }
        
        if 'departure_station' in self.df.columns and 'arrival_station' in self.df.columns:
            self.df['route_pair'] = self.df['departure_station'] + ' → ' + self.df['arrival_station']
            route_pair_stats = self.df['route_pair'].value_counts().head(10)
            result['top_routes'] = {
                route: int(count) for route, count in route_pair_stats.items()
            }
        
        return result
    
    def get_overall_summary(self) -> Dict[str, Any]:
        return {
            "total_transactions": len(self.df),
            "total_revenue": float(self.df['fare'].sum()) if 'fare' in self.df.columns else 0,
            "avg_fare": float(self.df['fare'].mean()) if 'fare' in self.df.columns else 0,
            "avg_distance": float(self.df['distance'].mean()) if 'distance' in self.df.columns else 0,
            "avg_lead_time": float(self.df['lead_time'].mean()) if 'lead_time' in self.df.columns else 0,
            "unique_customers": int(self.df['customer_id'].nunique()) if 'customer_id' in self.df.columns else 0,
        }
