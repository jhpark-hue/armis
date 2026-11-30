import grpc
from concurrent import futures
import time
import json
import os
import psycopg2
import pandas as pd
from typing import Dict, Any

# Proto 파일에서 생성된 모듈 임포트
import analytics_pb2
import analytics_pb2_grpc

class AnalyticsServicer(analytics_pb2_grpc.AnalyticsServiceServicer):
    def __init__(self):
        self.db_url = os.getenv('DATABASE_URL')
        self.start_time = time.time()
    
    def _get_dataset_from_db(self, dataset_id: str) -> pd.DataFrame:
        """PostgreSQL에서 데이터셋 조회"""
        conn = psycopg2.connect(self.db_url)
        cursor = conn.cursor()
        
        cursor.execute(
            "SELECT data FROM \"analysisDatasets\" WHERE id = %s",
            (dataset_id,)
        )
        
        result = cursor.fetchone()
        cursor.close()
        conn.close()
        
        if not result:
            raise ValueError(f"Dataset {dataset_id} not found")
        
        return pd.DataFrame(result[0])
    
    def AnalyzeDataset(self, request, context):
        """단일 분석 요청 처리"""
        start_time = time.time()
        
        try:
            # 데이터셋 조회
            df = self._get_dataset_from_db(request.dataset_id)
            
            # 분석 타입별 로직 (예시)
            result = self._perform_analysis(df, request.analysis_type, dict(request.config))
            
            execution_time = (time.time() - start_time) * 1000
            
            return analytics_pb2.AnalysisResponse(
                success=True,
                analysis_type=request.analysis_type,
                result_json=json.dumps(result['data']),
                summary=result.get('summary', ''),
                execution_time_ms=execution_time
            )
        
        except Exception as e:
            return analytics_pb2.AnalysisResponse(
                success=False,
                analysis_type=request.analysis_type,
                result_json='{}',
                summary='',
                execution_time_ms=0,
                error=str(e)
            )
    
    def AnalyzeDatasetStream(self, request, context):
        """스트리밍 분석 (진행률 업데이트)"""
        try:
            # Stage 1: 데이터 로딩
            yield analytics_pb2.AnalysisProgress(
                progress=10,
                message='PostgreSQL에서 데이터 조회 중...',
                stage='loading'
            )
            
            df = self._get_dataset_from_db(request.dataset_id)
            
            # Stage 2: 분석 시작
            yield analytics_pb2.AnalysisProgress(
                progress=30,
                message='분석 시작...',
                stage='analyzing'
            )
            
            # Stage 3: 분석 진행
            yield analytics_pb2.AnalysisProgress(
                progress=60,
                message=f'{request.analysis_type} 분석 실행 중...',
                stage='analyzing'
            )
            
            result = self._perform_analysis(df, request.analysis_type, dict(request.config))
            
            # Stage 4: 완료
            yield analytics_pb2.AnalysisProgress(
                progress=100,
                message='분석 완료!',
                stage='completed',
                partial_result=json.dumps(result)
            )
        
        except Exception as e:
            yield analytics_pb2.AnalysisProgress(
                progress=0,
                message=f'에러 발생: {str(e)}',
                stage='error'
            )
    
    def HealthAnalysis(self, request, context):
        """건강검진 분석"""
        start_time = time.time()
        
        try:
            df = self._get_dataset_from_db(request.dataset_id)
            
            # 건강검진 분석 로직 (예시)
            from app.analytics.health import perform_health_analysis
            result = perform_health_analysis(df, request.sub_module, dict(request.params))
            
            execution_time = (time.time() - start_time) * 1000
            
            return analytics_pb2.AnalysisResponse(
                success=True,
                analysis_type=f'health_{request.sub_module}',
                result_json=json.dumps(result),
                summary=result.get('summary', ''),
                execution_time_ms=execution_time
            )
        
        except Exception as e:
            return analytics_pb2.AnalysisResponse(
                success=False,
                error=str(e)
            )
    
    def PurchasePatternAnalysis(self, request, context):
        """구매 패턴 분석"""
        start_time = time.time()
        
        try:
            df = self._get_dataset_from_db(request.dataset_id)
            
            # 구매 패턴 분석 로직
            from app.analytics.purchase import perform_purchase_analysis
            result = perform_purchase_analysis(df, request.analysis_module, dict(request.params))
            
            execution_time = (time.time() - start_time) * 1000
            
            return analytics_pb2.AnalysisResponse(
                success=True,
                analysis_type=f'purchase_{request.analysis_module}',
                result_json=json.dumps(result),
                summary=result.get('summary', ''),
                execution_time_ms=execution_time
            )
        
        except Exception as e:
            return analytics_pb2.AnalysisResponse(
                success=False,
                error=str(e)
            )
    
    def MLAnalysis(self, request, context):
        """ML/DL 분석"""
        start_time = time.time()
        
        try:
            df = self._get_dataset_from_db(request.dataset_id)
            
            # ML 분석 로직
            from app.analytics.ml import perform_ml_analysis
            result = perform_ml_analysis(df, request.algorithm, dict(request.params))
            
            execution_time = (time.time() - start_time) * 1000
            
            return analytics_pb2.AnalysisResponse(
                success=True,
                analysis_type=f'ml_{request.algorithm}',
                result_json=json.dumps(result),
                summary=result.get('summary', ''),
                execution_time_ms=execution_time
            )
        
        except Exception as e:
            return analytics_pb2.AnalysisResponse(
                success=False,
                error=str(e)
            )
    
    def NLPAnalysis(self, request, context):
        """NLP 분석"""
        start_time = time.time()
        
        try:
            df = self._get_dataset_from_db(request.dataset_id)
            
            # NLP 분석 로직
            from app.analytics.nlp import perform_nlp_analysis
            result = perform_nlp_analysis(
                df, 
                request.text_column, 
                list(request.analysis_types),
                request.batch_size
            )
            
            execution_time = (time.time() - start_time) * 1000
            
            return analytics_pb2.AnalysisResponse(
                success=True,
                analysis_type='nlp',
                result_json=json.dumps(result),
                summary=result.get('summary', ''),
                execution_time_ms=execution_time
            )
        
        except Exception as e:
            return analytics_pb2.AnalysisResponse(
                success=False,
                error=str(e)
            )
    
    def HealthCheck(self, request, context):
        """헬스체크"""
        try:
            # DB 연결 테스트
            conn = psycopg2.connect(self.db_url)
            conn.close()
            db_connected = True
        except:
            db_connected = False
        
        uptime = int(time.time() - self.start_time)
        
        return analytics_pb2.HealthCheckResponse(
            healthy=db_connected,
            service='python-analytics-grpc',
            version='2.0.0',
            uptime_seconds=uptime,
            database_connected=db_connected
        )
    
    def _perform_analysis(self, df: pd.DataFrame, analysis_type: str, config: Dict[str, Any]) -> Dict[str, Any]:
        """분석 수행 (예시)"""
        # 실제 분석 로직 구현
        return {
            'data': {'rows': len(df), 'columns': len(df.columns)},
            'summary': f'{analysis_type} 분석 완료'
        }


def serve():
    """gRPC 서버 시작"""
    server = grpc.server(futures.ThreadPoolExecutor(max_workers=10))
    analytics_pb2_grpc.add_AnalyticsServiceServicer_to_server(
        AnalyticsServicer(), server
    )
    
    server.add_insecure_port('[::]:50051')
    print('[gRPC] Analytics service listening on port 50051')
    server.start()
    server.wait_for_termination()


if __name__ == '__main__':
    serve()
