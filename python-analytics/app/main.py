#!/usr/bin/env python3
"""
Python Analytics Service - FastAPI Application
통계 분석, gRPC, Celery 통합 서비스
"""

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Dict, List, Any, Optional
import os
import psycopg2
from psycopg2.extras import RealDictCursor
import json

# FastAPI 앱 초기화
app = FastAPI(
    title="Python Analytics API",
    description="AI 빅데이터 분석 플랫폼 - Python 통계 엔진",
    version="2.0.0"
)

# CORS 설정
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# 환경 변수
DATABASE_URL = os.getenv('DATABASE_URL', '')
REDIS_URL = os.getenv('REDIS_URL', 'redis://localhost:6379/0')


# ========== 모델 정의 ==========

class HealthResponse(BaseModel):
    """헬스체크 응답"""
    status: str
    version: str
    service: str
    database_connected: bool
    redis_connected: bool


class AnalysisRequest(BaseModel):
    """분석 요청"""
    type: str
    dataset_id: Optional[str] = None
    data: Optional[List[Dict[str, Any]]] = None
    params: Dict[str, Any] = {}


class AnalysisResponse(BaseModel):
    """분석 응답"""
    success: bool
    result: Optional[Dict[str, Any]] = None
    error: Optional[str] = None




# ========== 헬퍼 함수 ==========

def check_database_connection() -> bool:
    """데이터베이스 연결 확인"""
    if not DATABASE_URL:
        return False
    try:
        conn = psycopg2.connect(DATABASE_URL)
        conn.close()
        return True
    except Exception:
        return False


def check_redis_connection() -> bool:
    """Redis 연결 확인"""
    try:
        import redis
        r = redis.from_url(REDIS_URL)
        r.ping()
        return True
    except Exception:
        return False


# ========== API 엔드포인트 ==========

@app.get("/")
async def root():
    """루트 엔드포인트"""
    return {
        "service": "Python Analytics API",
        "version": "2.0.0",
        "status": "online"
    }


@app.get("/health", response_model=HealthResponse)
async def health_check():
    """헬스체크 엔드포인트"""
    db_connected = check_database_connection()
    redis_connected = check_redis_connection()
    
    return HealthResponse(
        status="healthy" if db_connected else "degraded",
        version="2.0.0",
        service="python-analytics",
        database_connected=db_connected,
        redis_connected=redis_connected
    )


@app.get("/api/status")
async def get_status():
    """서비스 상태 조회"""
    return {
        "service": "python-analytics",
        "status": "running",
        "endpoints": {
            "health": "/health",
            "grpc": "port 50051",
            "celery_queues": ["analytics", "ml", "nlp"]
        }
    }


@app.post("/analyze", response_model=AnalysisResponse)
async def analyze(request: AnalysisRequest):
    """
    통계 분석 실행
    
    벡터화된 조건부 로직 및 고급 분석 기능 제공
    """
    try:
        # 상대 경로와 절대 경로 모두 시도
        try:
            from .analytics_engine import run_analysis
        except ImportError:
            try:
                from analytics_engine import run_analysis
            except ImportError:
                import sys
                import os
                # 현재 파일 디렉토리를 path에 추가
                current_dir = os.path.dirname(os.path.abspath(__file__))
                if current_dir not in sys.path:
                    sys.path.insert(0, current_dir)
                from analytics_engine import run_analysis
        
        if not request.data:
            return AnalysisResponse(
                success=False,
                error="분석할 데이터가 필요합니다"
            )
        
        result = run_analysis(
            analysis_type=request.type,
            data=request.data,
            params=request.params
        )
        
        return AnalysisResponse(
            success=result.get('success', False),
            result=result,
            error=result.get('error')
        )
        
    except ImportError as e:
        return AnalysisResponse(
            success=False,
            error=f"분석 엔진 로드 실패: {str(e)}"
        )
    except Exception as e:
        return AnalysisResponse(
            success=False,
            error=str(e)
        )


# ========== 애플리케이션 시작 ==========

@app.on_event("startup")
async def startup_event():
    """애플리케이션 시작 시 실행"""
    print("=" * 60)
    print("Python Analytics Service Starting...")
    print(f"FastAPI Version: 2.0.0")
    print(f"Database URL: {DATABASE_URL[:50] if DATABASE_URL else 'Not configured'}...")
    print(f"Redis URL: {REDIS_URL}")
    print("=" * 60)
    
    # 연결 테스트
    db_status = "✓ Connected" if check_database_connection() else "✗ Failed"
    redis_status = "✓ Connected" if check_redis_connection() else "✗ Failed"
    
    print(f"Database: {db_status}")
    print(f"Redis: {redis_status}")
    print("=" * 60)


@app.on_event("shutdown")
async def shutdown_event():
    """애플리케이션 종료 시 실행"""
    print("Python Analytics Service Shutting down...")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
