from celery import Celery
import os

# Redis URL
REDIS_URL = os.getenv('REDIS_URL', 'redis://localhost:6379/0')

# Celery 앱 생성
celery_app = Celery(
    'analytics_tasks',
    broker=REDIS_URL,
    backend=REDIS_URL
)

# Celery 설정
celery_app.conf.update(
    task_serializer='json',
    accept_content=['json'],
    result_serializer='json',
    timezone='Asia/Seoul',
    enable_utc=True,
    task_track_started=True,
    task_time_limit=30 * 60,  # 30분 타임아웃
    result_expires=3600,  # 1시간 후 결과 만료
    worker_prefetch_multiplier=1,  # 1개씩 처리
    worker_max_tasks_per_child=1000,  # 1000개 처리 후 워커 재시작
)

# Task routes
celery_app.conf.task_routes = {
    'app.celery_tasks.analytics_tasks.analyze_large_dataset': {'queue': 'analytics'},
    'app.celery_tasks.analytics_tasks.batch_ml_analysis': {'queue': 'ml'},
    'app.celery_tasks.analytics_tasks.batch_nlp_analysis': {'queue': 'nlp'},
}
