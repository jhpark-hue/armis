"""
RFM 분석 모듈
고객 세분화를 위한 Recency-Frequency-Monetary 분석
"""

import pandas as pd
import numpy as np
from typing import Dict, Any, List, Optional
from dataclasses import dataclass
from datetime import datetime, timedelta
from sklearn.preprocessing import StandardScaler
from sklearn.cluster import KMeans


@dataclass
class RFMScore:
    """RFM 점수"""
    recency: int  # 1-5 (5가 최근)
    frequency: int  # 1-5 (5가 빈번)
    monetary: int  # 1-5 (5가 고가치)
    
    @property
    def total_score(self) -> int:
        return self.recency + self.frequency + self.monetary
    
    @property
    def segment_code(self) -> str:
        return f"{self.recency}{self.frequency}{self.monetary}"


class RFMAnalyzer:
    """
    RFM 분석기
    
    고객의 구매 행동을 세 가지 차원으로 분석:
    - Recency (최근성): 마지막 구매일로부터의 일수
    - Frequency (구매빈도): 총 구매 횟수
    - Monetary (구매금액): 총 구매 금액
    """
    
    def __init__(self, df: pd.DataFrame):
        self.df = df
        self.rfm_df = None
        self.customer_segments = None
    
    def _safe_qcut(
        self,
        series: pd.Series,
        labels: List[int],
        ascending: bool = True
    ) -> pd.Series:
        """
        안전한 분위수 기반 점수 할당
        
        pd.qcut에서 발생할 수 있는 중복 bin edges 문제를 처리합니다.
        - 먼저 qcut 시도
        - 실패하면 rank 기반 할당으로 폴백
        """
        n_quantiles = len(labels)
        
        try:
            # qcut 시도 (중복 drop)
            if ascending:
                result = pd.qcut(
                    series.rank(method='first'), 
                    n_quantiles, 
                    labels=labels, 
                    duplicates='drop'
                )
            else:
                result = pd.qcut(
                    series, 
                    n_quantiles, 
                    labels=labels, 
                    duplicates='drop'
                )
            return result.astype(int)
        except ValueError:
            # qcut 실패 시 rank 기반 할당
            ranks = series.rank(method='first', ascending=ascending)
            n = len(ranks)
            
            # 순위를 n_quantiles개 구간으로 나누기
            scores = pd.cut(
                ranks, 
                bins=n_quantiles, 
                labels=labels,
                include_lowest=True
            )
            
            # 여전히 실패하면 단순 등분할
            if scores.isna().any():
                quantile_size = n // n_quantiles
                result = []
                for i, (idx, rank) in enumerate(ranks.items()):
                    bin_idx = min(int((rank - 1) // quantile_size), n_quantiles - 1)
                    result.append(labels[bin_idx])
                return pd.Series(result, index=series.index).astype(int)
            
            return scores.astype(int)
    
    def calculate_rfm(
        self,
        customer_id_col: str,
        purchase_date_col: str,
        amount_col: str,
        reference_date: Optional[datetime] = None
    ) -> Dict[str, Any]:
        """
        RFM 지표 계산
        
        Args:
            customer_id_col: 고객 ID 컬럼
            purchase_date_col: 구매일자 컬럼
            amount_col: 구매금액 컬럼
            reference_date: 기준일 (없으면 데이터 최신일 + 1일)
        
        Returns:
            RFM 분석 결과
        """
        required_cols = [customer_id_col, purchase_date_col, amount_col]
        missing = [c for c in required_cols if c not in self.df.columns]
        if missing:
            return {"error": f"필수 컬럼 누락: {missing}"}
        
        # 날짜 변환
        df = self.df.copy()
        df[purchase_date_col] = pd.to_datetime(df[purchase_date_col], errors='coerce')
        df = df.dropna(subset=[purchase_date_col, amount_col])
        
        # 기준일 설정
        if reference_date is None:
            reference_date = df[purchase_date_col].max() + timedelta(days=1)
        
        # RFM 계산
        rfm = df.groupby(customer_id_col).agg({
            purchase_date_col: lambda x: (reference_date - x.max()).days,
            amount_col: ['count', 'sum']
        })
        
        rfm.columns = ['recency', 'frequency', 'monetary']
        rfm = rfm.reset_index()
        
        # RFM 점수 부여 (5분위수 기준, 예외 처리 포함)
        rfm['r_score'] = self._safe_qcut(rfm['recency'], [5, 4, 3, 2, 1], ascending=False)
        rfm['f_score'] = self._safe_qcut(rfm['frequency'], [1, 2, 3, 4, 5], ascending=True)
        rfm['m_score'] = self._safe_qcut(rfm['monetary'], [1, 2, 3, 4, 5], ascending=True)
        
        # 총점 및 세그먼트 코드
        rfm['rfm_score'] = rfm['r_score'] + rfm['f_score'] + rfm['m_score']
        rfm['segment_code'] = rfm['r_score'].astype(str) + rfm['f_score'].astype(str) + rfm['m_score'].astype(str)
        
        self.rfm_df = rfm
        
        # 고객 세그먼트 분류
        rfm['segment'] = rfm.apply(self._classify_segment, axis=1)
        
        return {
            "summary": self._get_rfm_summary(rfm),
            "segment_distribution": self._get_segment_distribution(rfm),
            "statistics": self._get_rfm_statistics(rfm),
            "customer_count": len(rfm),
            "reference_date": reference_date.strftime("%Y-%m-%d")
        }
    
    def _classify_segment(self, row) -> str:
        """RFM 점수 기반 세그먼트 분류"""
        r, f, m = row['r_score'], row['f_score'], row['m_score']
        total = row['rfm_score']
        
        # 상위 세그먼트
        if r >= 4 and f >= 4 and m >= 4:
            return "VIP"
        elif r >= 4 and f >= 4:
            return "로열고객"
        elif r >= 4 and m >= 4:
            return "고가치고객"
        elif r >= 4:
            return "최근고객"
        # 중위 세그먼트
        elif f >= 4 and m >= 4:
            return "충성고객"
        elif f >= 4:
            return "빈번구매자"
        elif m >= 4:
            return "대량구매자"
        elif total >= 9:
            return "잠재고객"
        # 하위 세그먼트
        elif r <= 2 and f <= 2:
            return "이탈위험"
        elif r <= 2:
            return "이탈고객"
        else:
            return "일반고객"
    
    def _get_rfm_summary(self, rfm: pd.DataFrame) -> Dict[str, Any]:
        """RFM 요약 통계"""
        return {
            "recency": {
                "mean": float(rfm['recency'].mean()),
                "median": float(rfm['recency'].median()),
                "std": float(rfm['recency'].std()),
                "min": float(rfm['recency'].min()),
                "max": float(rfm['recency'].max())
            },
            "frequency": {
                "mean": float(rfm['frequency'].mean()),
                "median": float(rfm['frequency'].median()),
                "std": float(rfm['frequency'].std()),
                "min": float(rfm['frequency'].min()),
                "max": float(rfm['frequency'].max())
            },
            "monetary": {
                "mean": float(rfm['monetary'].mean()),
                "median": float(rfm['monetary'].median()),
                "std": float(rfm['monetary'].std()),
                "min": float(rfm['monetary'].min()),
                "max": float(rfm['monetary'].max())
            }
        }
    
    def _get_segment_distribution(self, rfm: pd.DataFrame) -> Dict[str, Any]:
        """세그먼트별 분포"""
        segment_counts = rfm['segment'].value_counts()
        total = len(rfm)
        
        result = {}
        for segment, count in segment_counts.items():
            segment_data = rfm[rfm['segment'] == segment]
            result[segment] = {
                "count": int(count),
                "percentage": float(count / total * 100),
                "avg_recency": float(segment_data['recency'].mean()),
                "avg_frequency": float(segment_data['frequency'].mean()),
                "avg_monetary": float(segment_data['monetary'].mean())
            }
        
        return result
    
    def _get_rfm_statistics(self, rfm: pd.DataFrame) -> Dict[str, Any]:
        """RFM 점수 통계"""
        return {
            "score_distribution": rfm.groupby('rfm_score').size().to_dict(),
            "r_score_distribution": rfm['r_score'].value_counts().to_dict(),
            "f_score_distribution": rfm['f_score'].value_counts().to_dict(),
            "m_score_distribution": rfm['m_score'].value_counts().to_dict()
        }
    
    def cluster_rfm(
        self,
        n_clusters: int = 6,
        features: List[str] = None
    ) -> Dict[str, Any]:
        """
        RFM 기반 군집 분석
        
        Args:
            n_clusters: 군집 수 (기본값: 6)
            features: 군집화에 사용할 특성 (기본값: R, F, M)
        
        Returns:
            군집 분석 결과
        """
        if self.rfm_df is None:
            return {"error": "먼저 calculate_rfm()을 실행하세요"}
        
        if features is None:
            features = ['recency', 'frequency', 'monetary']
        
        # 표준화
        scaler = StandardScaler()
        rfm_scaled = scaler.fit_transform(self.rfm_df[features])
        
        # K-Means 클러스터링
        kmeans = KMeans(n_clusters=n_clusters, random_state=42, n_init=10)
        self.rfm_df['cluster'] = kmeans.fit_predict(rfm_scaled)
        
        # 군집별 프로파일
        cluster_profiles = {}
        for cluster_id in range(n_clusters):
            cluster_data = self.rfm_df[self.rfm_df['cluster'] == cluster_id]
            
            cluster_profiles[int(cluster_id)] = {
                "size": int(len(cluster_data)),
                "percentage": float(len(cluster_data) / len(self.rfm_df) * 100),
                "avg_recency": float(cluster_data['recency'].mean()),
                "avg_frequency": float(cluster_data['frequency'].mean()),
                "avg_monetary": float(cluster_data['monetary'].mean()),
                "avg_rfm_score": float(cluster_data['rfm_score'].mean()),
                "interpretation": self._interpret_cluster(cluster_data)
            }
        
        return {
            "n_clusters": n_clusters,
            "cluster_profiles": cluster_profiles,
            "inertia": float(kmeans.inertia_),
            "centroids": [[float(x) for x in row] for row in kmeans.cluster_centers_]
        }
    
    def _interpret_cluster(self, cluster_data: pd.DataFrame) -> str:
        """군집 특성 해석"""
        interpretations = []
        
        avg_r = cluster_data['recency'].mean()
        avg_f = cluster_data['frequency'].mean()
        avg_m = cluster_data['monetary'].mean()
        
        # 전체 평균과 비교
        if self.rfm_df is not None:
            overall_r = self.rfm_df['recency'].mean()
            overall_f = self.rfm_df['frequency'].mean()
            overall_m = self.rfm_df['monetary'].mean()
            
            if avg_r < overall_r * 0.7:
                interpretations.append("최근 활동")
            elif avg_r > overall_r * 1.3:
                interpretations.append("오래된 고객")
            
            if avg_f > overall_f * 1.3:
                interpretations.append("고빈도 구매")
            elif avg_f < overall_f * 0.7:
                interpretations.append("저빈도 구매")
            
            if avg_m > overall_m * 1.3:
                interpretations.append("고가치 고객")
            elif avg_m < overall_m * 0.7:
                interpretations.append("저가치 고객")
        
        return " | ".join(interpretations) if interpretations else "일반 고객군"
    
    def find_optimal_clusters(
        self,
        max_clusters: int = 10,
        features: List[str] = None
    ) -> Dict[str, Any]:
        """
        최적 군집 수 결정 (엘보우 기법 + 실루엣 점수)
        
        Args:
            max_clusters: 최대 군집 수
            features: 사용할 특성
        
        Returns:
            최적 군집 분석 결과
        """
        if self.rfm_df is None:
            return {"error": "먼저 calculate_rfm()을 실행하세요"}
        
        from sklearn.metrics import silhouette_score
        
        if features is None:
            features = ['recency', 'frequency', 'monetary']
        
        # 표준화
        scaler = StandardScaler()
        rfm_scaled = scaler.fit_transform(self.rfm_df[features])
        
        # 엘보우 기법
        inertias = []
        silhouette_scores = []
        
        for k in range(2, min(max_clusters + 1, len(self.rfm_df) // 10 + 2)):
            kmeans = KMeans(n_clusters=k, random_state=42, n_init=10)
            labels = kmeans.fit_predict(rfm_scaled)
            inertias.append(float(kmeans.inertia_))
            
            if k > 1:
                sil_score = silhouette_score(rfm_scaled, labels)
                silhouette_scores.append(float(sil_score))
            else:
                silhouette_scores.append(0)
        
        # 최적 클러스터 수 결정
        # 엘보우 포인트 찾기 (2차 미분)
        if len(inertias) >= 3:
            second_diff = np.diff(np.diff(inertias))
            elbow_k = np.argmax(second_diff) + 3  # +3 because of double diff and start from 2
        else:
            elbow_k = 2
        
        # 실루엣 점수 최대 클러스터
        best_silhouette_k = np.argmax(silhouette_scores) + 2
        
        return {
            "elbow_method": {
                "recommended_k": int(elbow_k),
                "inertias": {str(k+2): v for k, v in enumerate(inertias)}
            },
            "silhouette_method": {
                "recommended_k": int(best_silhouette_k),
                "scores": {str(k+2): v for k, v in enumerate(silhouette_scores)}
            },
            "recommendation": f"엘보우 추천: K={elbow_k}, 실루엣 최고: K={best_silhouette_k}"
        }
