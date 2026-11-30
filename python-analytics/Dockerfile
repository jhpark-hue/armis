FROM python:3.11-slim-bookworm

WORKDIR /app

ARG OFFLINE_MODE=false

RUN if [ "$OFFLINE_MODE" = "false" ]; then \
        apt-get update && apt-get install -y \
        gcc \
        g++ \
        curl \
        fonts-nanum \
        && fc-cache -fv \
        && rm -rf /var/lib/apt/lists/* || echo "Warning: apt-get failed, continuing anyway..."; \
    else \
        echo "Offline mode: skipping apt-get"; \
    fi

COPY server/python-stats-api/requirements.txt .
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch \
    && pip install --no-cache-dir -r requirements.txt \
    && pip check \
    && python -c 'from prophet import Prophet; Prophet(stan_backend="CMDSTANPY")'

COPY server/python-stats-api/ ./

EXPOSE 8000 50051

HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=5 \
    CMD curl -f http://localhost:8000/health || exit 1

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "2"]
