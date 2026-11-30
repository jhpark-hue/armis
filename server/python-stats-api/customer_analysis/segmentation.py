import pandas as pd
import numpy as np
from typing import Dict, Any, Optional, List
from sklearn.preprocessing import StandardScaler
from sklearn.cluster import KMeans, DBSCAN
from sklearn.metrics import silhouette_score


class CustomerSegmentation:
    def __init__(self, df: pd.DataFrame):
        self.df = df
        self.scaler = StandardScaler()
        self.kmeans_model = None
        self.dbscan_model = None
    
    def segment_customers(self, method: str = "kmeans", n_clusters: int = 4) -> Dict[str, Any]:
        features = self._prepare_features()
        
        if features is None:
            return {"error": "Insufficient numeric features for clustering"}
        
        if method == "kmeans":
            return self._kmeans_segmentation(features, n_clusters)
        elif method == "dbscan":
            return self._dbscan_segmentation(features)
        else:
            return {"error": f"Unknown method: {method}"}
    
    def _prepare_features(self) -> Optional[pd.DataFrame]:
        feature_cols = []
        
        if 'age_group' in self.df.columns:
            feature_cols.append('age_group')
        
        if 'fare' in self.df.columns:
            feature_cols.append('fare')
        
        if 'distance' in self.df.columns:
            feature_cols.append('distance')
        
        if 'lead_time' in self.df.columns:
            feature_cols.append('lead_time')
        
        if 'fare_per_km' in self.df.columns:
            feature_cols.append('fare_per_km')
        
        if len(feature_cols) < 2:
            return None
        
        features = self.df[feature_cols].dropna()
        
        return features
    
    def _kmeans_segmentation(self, features: pd.DataFrame, n_clusters: int) -> Dict[str, Any]:
        X_scaled = self.scaler.fit_transform(features)
        
        self.kmeans_model = KMeans(n_clusters=n_clusters, random_state=42, n_init=10)
        labels = self.kmeans_model.fit_predict(X_scaled)
        
        self.df.loc[features.index, 'cluster'] = labels
        
        cluster_profiles = self._generate_cluster_profiles(labels, features)
        
        return {
            "method": "kmeans",
            "n_clusters": int(n_clusters),
            "labels": [int(x) for x in labels],
            "cluster_sizes": {
                str(i): int(count) for i, count in enumerate(np.bincount(labels))
            },
            "cluster_profiles": cluster_profiles,
            "centroids": [[float(x) for x in row] for row in self.kmeans_model.cluster_centers_],
            "inertia": float(self.kmeans_model.inertia_),
        }
    
    def _dbscan_segmentation(self, features: pd.DataFrame, eps: float = 0.5, min_samples: int = 5) -> Dict[str, Any]:
        X_scaled = self.scaler.fit_transform(features)
        
        self.dbscan_model = DBSCAN(eps=eps, min_samples=min_samples)
        labels = self.dbscan_model.fit_predict(X_scaled)
        
        self.df.loc[features.index, 'cluster'] = labels
        
        n_clusters = len(set(labels)) - (1 if -1 in labels else 0)
        n_noise = list(labels).count(-1)
        
        cluster_profiles = self._generate_cluster_profiles(labels, features)
        
        return {
            "method": "dbscan",
            "n_clusters": int(n_clusters),
            "n_noise_points": int(n_noise),
            "labels": [int(x) for x in labels],
            "cluster_sizes": {
                str(i): int(count) for i, count in zip(*np.unique(labels, return_counts=True))
            },
            "cluster_profiles": cluster_profiles,
        }
    
    def _generate_cluster_profiles(self, labels: np.ndarray, features: pd.DataFrame) -> Dict[str, Any]:
        profiles = {}
        
        unique_labels = np.unique(labels)
        
        for label in unique_labels:
            if label == -1:
                continue
            
            cluster_mask = labels == label
            cluster_data = features[cluster_mask]
            
            profile = {
                "size": int(cluster_mask.sum()),
                "features": {}
            }
            
            for col in features.columns:
                profile["features"][col] = {
                    "mean": float(cluster_data[col].mean()),
                    "median": float(cluster_data[col].median()),
                    "std": float(cluster_data[col].std()),
                }
            
            profile["interpretation"] = self._interpret_cluster(profile["features"])
            
            profiles[int(label)] = profile
        
        return profiles
    
    def _interpret_cluster(self, features: Dict[str, Dict[str, float]]) -> str:
        interpretations = []
        
        if 'age_group' in features:
            avg_age = features['age_group']['mean']
            if avg_age < 30:
                interpretations.append("청년층")
            elif avg_age < 50:
                interpretations.append("중년층")
            else:
                interpretations.append("장년층")
        
        if 'fare' in features:
            avg_fare = features['fare']['mean']
            if avg_fare > 60000:
                interpretations.append("고가격대 선호")
            elif avg_fare > 40000:
                interpretations.append("중가격대 선호")
            else:
                interpretations.append("저가격대 선호")
        
        if 'lead_time' in features:
            avg_lead = features['lead_time']['mean']
            if avg_lead < 3:
                interpretations.append("즉시 예약형")
            elif avg_lead > 14:
                interpretations.append("사전 계획형")
            else:
                interpretations.append("일반 예약형")
        
        if 'distance' in features:
            avg_dist = features['distance']['mean']
            if avg_dist > 300:
                interpretations.append("장거리 여행")
            elif avg_dist > 150:
                interpretations.append("중거리 여행")
            else:
                interpretations.append("단거리 여행")
        
        return " | ".join(interpretations) if interpretations else "일반 고객"
    
    def find_optimal_clusters(
        self,
        max_clusters: int = 10,
        feature_cols: Optional[List[str]] = None
    ) -> Dict[str, Any]:
        """
        최적 군집 수 결정 (엘보우 기법 + 실루엣 점수)
        
        Args:
            max_clusters: 최대 군집 수 (기본: 10)
            feature_cols: 사용할 특성 컬럼 (기본: 자동 선택)
        
        Returns:
            엘보우/실루엣 분석 결과 및 추천 군집 수
        """
        if feature_cols is None:
            features = self._prepare_features()
        else:
            available_cols = [c for c in feature_cols if c in self.df.columns]
            if len(available_cols) < 2:
                return {"error": "군집화를 위한 충분한 특성이 없습니다"}
            features = self.df[available_cols].dropna()
        
        if features is None or len(features) < 10:
            return {"error": "군집화를 위한 충분한 데이터가 없습니다"}
        
        X_scaled = self.scaler.fit_transform(features)
        
        # 엘보우 기법 (Inertia)
        inertias = []
        silhouette_scores = []
        k_range = range(2, min(max_clusters + 1, len(features) // 10 + 2))
        
        for k in k_range:
            kmeans = KMeans(n_clusters=k, random_state=42, n_init=10)
            labels = kmeans.fit_predict(X_scaled)
            
            inertias.append(float(kmeans.inertia_))
            
            # 실루엣 점수
            if len(set(labels)) > 1:
                sil_score = silhouette_score(X_scaled, labels)
                silhouette_scores.append(float(sil_score))
            else:
                silhouette_scores.append(0.0)
        
        # 엘보우 포인트 찾기 (2차 미분법)
        elbow_k = self._find_elbow_point(list(k_range), inertias)
        
        # 실루엣 점수 최대 클러스터
        if silhouette_scores:
            best_silhouette_idx = np.argmax(silhouette_scores)
            best_silhouette_k = list(k_range)[best_silhouette_idx]
            best_silhouette_score = silhouette_scores[best_silhouette_idx]
        else:
            best_silhouette_k = 2
            best_silhouette_score = 0
        
        return {
            "elbow_method": {
                "recommended_k": int(elbow_k),
                "inertias": {str(k): v for k, v in zip(k_range, inertias)}
            },
            "silhouette_method": {
                "recommended_k": int(best_silhouette_k),
                "best_score": float(best_silhouette_score),
                "scores": {str(k): v for k, v in zip(k_range, silhouette_scores)}
            },
            "combined_recommendation": self._combine_recommendations(elbow_k, best_silhouette_k),
            "sample_size": len(features),
            "features_used": list(features.columns)
        }
    
    def _find_elbow_point(self, k_values: List[int], inertias: List[float]) -> int:
        """
        엘보우 포인트 탐지 (기울기 변화율 기반)
        """
        if len(inertias) < 3:
            return k_values[0] if k_values else 2
        
        # 정규화
        inertias_norm = np.array(inertias)
        inertias_norm = (inertias_norm - inertias_norm.min()) / (inertias_norm.max() - inertias_norm.min() + 1e-10)
        
        # 곡률 계산 (2차 미분)
        second_diff = np.diff(np.diff(inertias_norm))
        
        if len(second_diff) == 0:
            return k_values[1] if len(k_values) > 1 else k_values[0]
        
        # 곡률이 가장 큰 지점 (엘보우)
        elbow_idx = np.argmax(second_diff) + 1  # +1 for first diff offset
        
        return k_values[min(elbow_idx + 1, len(k_values) - 1)]  # +1 for second diff offset
    
    def _combine_recommendations(self, elbow_k: int, silhouette_k: int) -> Dict[str, Any]:
        """
        엘보우와 실루엣 결과 종합 추천
        """
        if elbow_k == silhouette_k:
            return {
                "final_k": elbow_k,
                "confidence": "높음",
                "message": f"엘보우와 실루엣 모두 K={elbow_k}를 추천합니다."
            }
        
        # 두 방법의 추천이 다른 경우
        diff = abs(elbow_k - silhouette_k)
        
        if diff == 1:
            # 1 차이: 평균 또는 실루엣 선호
            final_k = silhouette_k
            confidence = "중간"
            message = f"실루엣 추천 K={silhouette_k}를 권장합니다 (엘보우: K={elbow_k})"
        else:
            # 큰 차이: 실루엣 우선
            final_k = silhouette_k
            confidence = "낮음"
            message = f"실루엣 추천 K={silhouette_k}를 우선 사용하되, K={elbow_k}도 검토하세요."
        
        return {
            "final_k": final_k,
            "confidence": confidence,
            "message": message,
            "elbow_k": elbow_k,
            "silhouette_k": silhouette_k
        }
