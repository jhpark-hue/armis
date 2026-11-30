#!/bin/sh
# Streaming 서비스 설정 스크립트 (Kafka + ClickHouse)
# 서비스 시작 후 초기 설정을 수행합니다.
# busybox 이미지에서 실행됩니다 (nc, wget 사용 가능)

set -e

echo "=================================================="
echo "Streaming 서비스 초기 설정 시작"
echo "=================================================="

# 환경 변수 기본값
KAFKA_HOST="${KAFKA_HOST:-kafka}"
KAFKA_PORT="${KAFKA_PORT:-9092}"
CLICKHOUSE_HOST="${CLICKHOUSE_HOST:-clickhouse}"
CLICKHOUSE_HTTP_PORT="${CLICKHOUSE_HTTP_PORT:-8123}"
APP_URL="${APP_URL:-http://app:5000}"

MAX_RETRIES=30
RETRY_INTERVAL=5

# Kafka 연결 확인 (nc 사용)
echo "Kafka 연결 확인 중..."
i=1
while [ $i -le $MAX_RETRIES ]; do
  if nc -z "${KAFKA_HOST}" "${KAFKA_PORT}" 2>/dev/null; then
    echo "Kafka 연결 성공"
    break
  fi
  if [ $i -eq $MAX_RETRIES ]; then
    echo "Kafka 연결 실패 (타임아웃)"
    exit 1
  fi
  echo "Kafka 대기 중... ($i/$MAX_RETRIES)"
  sleep $RETRY_INTERVAL
  i=$((i + 1))
done

# ClickHouse 연결 확인 (wget 사용 - busybox에는 curl 없음)
echo "ClickHouse 연결 확인 중..."
i=1
while [ $i -le $MAX_RETRIES ]; do
  if wget -q -O /dev/null "http://${CLICKHOUSE_HOST}:${CLICKHOUSE_HTTP_PORT}/ping" 2>/dev/null; then
    echo "ClickHouse 연결 성공"
    break
  fi
  if [ $i -eq $MAX_RETRIES ]; then
    echo "ClickHouse 연결 실패 (타임아웃)"
    exit 1
  fi
  echo "ClickHouse 대기 중... ($i/$MAX_RETRIES)"
  sleep $RETRY_INTERVAL
  i=$((i + 1))
done

# ClickHouse 기본 테이블 생성 (분석 이벤트 로그용)
echo "ClickHouse 기본 테이블 생성 중..."
# wget을 사용하여 POST 요청 (busybox)
wget -q -O /dev/null --post-data="
CREATE TABLE IF NOT EXISTS bigdata.analytics_events (
    event_id UUID DEFAULT generateUUIDv4(),
    event_type String,
    event_time DateTime64(3) DEFAULT now64(3),
    user_id String,
    session_id String,
    dataset_id String,
    query_text String,
    response_time_ms UInt32,
    model_used String,
    metadata String
) ENGINE = MergeTree()
ORDER BY (event_time, event_type)
PARTITION BY toYYYYMM(event_time)
TTL event_time + INTERVAL 1 YEAR
" "http://${CLICKHOUSE_HOST}:${CLICKHOUSE_HTTP_PORT}/" 2>/dev/null || echo "테이블이 이미 존재하거나 생성 중 오류 발생"

# Kafka 토픽 생성 (기본 토픽들)
echo "Kafka 기본 토픽 확인 중..."
# 토픽은 자동 생성되므로 별도 작업 불필요

# 앱에 Streaming 서비스 가용성 알림
echo "앱에 Streaming 서비스 상태 알림..."
i=1
while [ $i -le 10 ]; do
  if wget -q -O /dev/null "${APP_URL}/api/health" 2>/dev/null; then
    wget -q -O /dev/null --post-data='{"kafka": true, "clickhouse": true}' \
      --header="Content-Type: application/json" \
      "${APP_URL}/api/streaming/status" 2>/dev/null || true
    echo "앱에 Streaming 서비스 상태 전송 완료"
    break
  fi
  echo "앱 서버 대기 중... ($i/10)"
  sleep 5
  i=$((i + 1))
done

echo "=================================================="
echo "Streaming 서비스 설정 완료"
echo "   - Kafka: ${KAFKA_HOST}:${KAFKA_PORT}"
echo "   - ClickHouse: http://${CLICKHOUSE_HOST}:${CLICKHOUSE_HTTP_PORT}"
echo "=================================================="
