FROM python:3.12-slim-bookworm

WORKDIR /app

# 오프라인/폐쇄망 환경 지원을 위한 빌드 인수
ARG OFFLINE_MODE=false

# 필요한 시스템 패키지 및 한글 폰트 설치 (온라인 환경)
# 폐쇄망에서는 OFFLINE_MODE=true로 빌드하면 건너뜀
RUN if [ "$OFFLINE_MODE" = "false" ]; then \
        apt-get update && apt-get install -y \
        gcc \
        g++ \
        fonts-nanum \
        fonts-nanum-extra \
        fontconfig \
        && rm -rf /var/lib/apt/lists/* \
        && fc-cache -fv || echo "Warning: apt-get failed, continuing anyway..."; \
    else \
        echo "Offline mode: skipping apt-get"; \
    fi

# Python 의존성 설치
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# 애플리케이션 코드 복사
COPY . .

# 포트 노출
EXPOSE 8000

# 헬스 체크
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
    CMD python -c "import requests; requests.get('http://localhost:8000/health')"

# 애플리케이션 실행
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
