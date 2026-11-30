from .celery_config import celery_app
import psycopg2
import pandas as pd
import json
import os
import time
from typing import Dict, Any

DATABASE_URL = os.getenv('DATABASE_URL')

@celery_app.task(bind=True, name='analyze_large_dataset')
def analyze_large_dataset(self, dataset_id: str, analysis_type: str, config: Dict[str, Any]) -> Dict[str, Any]:
    """대용량 데이터셋 분석 (비동기)"""
    
    # 진행률 업데이트
    self.update_state(state='PROGRESS', meta={'progress': 10, 'message': 'PostgreSQL에서 데이터 조회 중...'})
    
    # 데이터 조회
    conn = psycopg2.connect(DATABASE_URL)
    cursor = conn.cursor()
    cursor.execute('SELECT data FROM "analysisDatasets" WHERE id = %s', (dataset_id,))
    result = cursor.fetchone()
    cursor.close()
    conn.close()
    
    if not result:
        raise ValueError(f'Dataset {dataset_id} not found')
    
    df = pd.DataFrame(result[0])
    
    self.update_state(state='PROGRESS', meta={'progress': 30, 'message': f'{analysis_type} 분석 시작...'})
    
    # 분석 수행
    start_time = time.time()
    
    if analysis_type == 'xgboost':
        from app.analytics.ml import xgboost_analysis
        analysis_result = xgboost_analysis(df, config)
    elif analysis_type == 'arima':
        from app.analytics.ml import arima_analysis
        analysis_result = arima_analysis(df, config)
    elif analysis_type == 'anomaly_detection':
        from app.analytics.ml import anomaly_detection
        analysis_result = anomaly_detection(df, config)
    elif analysis_type == 'cnn_pattern':
        from app.analytics.ml import cnn_pattern_analysis
        analysis_result = cnn_pattern_analysis(df, config)
    else:
        analysis_result = {'error': f'Unknown analysis type: {analysis_type}'}
    
    execution_time = (time.time() - start_time) * 1000
    
    self.update_state(state='PROGRESS', meta={'progress': 90, 'message': '결과 저장 중...'})
    
    return {
        'success': True,
        'dataset_id': dataset_id,
        'analysis_type': analysis_type,
        'result': analysis_result,
        'execution_time_ms': execution_time,
        'progress': 100
    }


@celery_app.task(bind=True, name='batch_ml_analysis')
def batch_ml_analysis(self, dataset_ids: list, algorithm: str, params: Dict[str, Any]) -> Dict[str, Any]:
    """배치 ML 분석"""
    results = []
    total = len(dataset_ids)
    
    for idx, dataset_id in enumerate(dataset_ids):
        progress = int((idx + 1) / total * 100)
        self.update_state(
            state='PROGRESS', 
            meta={
                'progress': progress, 
                'message': f'{idx + 1}/{total} 데이터셋 분석 중...',
                'current_dataset': dataset_id
            }
        )
        
        # 개별 데이터셋 분석
        result = analyze_large_dataset.apply(args=[dataset_id, algorithm, params]).get()
        results.append(result)
    
    return {
        'success': True,
        'total_datasets': total,
        'results': results
    }


@celery_app.task(bind=True, name='batch_nlp_analysis')
def batch_nlp_analysis(self, dataset_id: str, text_column: str, batch_size: int = 1000) -> Dict[str, Any]:
    """배치 NLP 분석 (대용량 텍스트)"""
    
    # 데이터 조회
    conn = psycopg2.connect(DATABASE_URL)
    cursor = conn.cursor()
    cursor.execute('SELECT data FROM "analysisDatasets" WHERE id = %s', (dataset_id,))
    result = cursor.fetchone()
    cursor.close()
    conn.close()
    
    if not result:
        raise ValueError(f'Dataset {dataset_id} not found')
    
    df = pd.DataFrame(result[0])
    total_rows = len(df)
    
    # 배치 처리
    nlp_results = []
    for batch_start in range(0, total_rows, batch_size):
        batch_end = min(batch_start + batch_size, total_rows)
        batch_df = df.iloc[batch_start:batch_end]
        
        progress = int((batch_end / total_rows) * 100)
        self.update_state(
            state='PROGRESS',
            meta={
                'progress': progress,
                'message': f'{batch_end}/{total_rows} 행 처리 중...',
                'current_batch': f'{batch_start}-{batch_end}'
            }
        )
        
        # NLP 분석
        from app.analytics.nlp import perform_nlp_batch
        batch_result = perform_nlp_batch(batch_df, text_column)
        nlp_results.extend(batch_result)
    
    return {
        'success': True,
        'dataset_id': dataset_id,
        'total_rows': total_rows,
        'results': nlp_results
    }


@celery_app.task(bind=True, name='schedule_dataset_reanalysis')
def schedule_dataset_reanalysis(self, dataset_id: str) -> Dict[str, Any]:
    """데이터셋 재분석 스케줄링"""
    
    # 메타데이터 분석
    from app.analytics.metadata import analyze_metadata
    metadata_result = analyze_metadata(dataset_id)
    
    # 추천 분석 타입별로 작업 큐잉
    for recommended_analysis in metadata_result.get('recommended_analyses', []):
        analyze_large_dataset.delay(
            dataset_id, 
            recommended_analysis['type'], 
            recommended_analysis['config']
        )
    
    return {
        'success': True,
        'dataset_id': dataset_id,
        'queued_analyses': len(metadata_result.get('recommended_analyses', []))
    }
