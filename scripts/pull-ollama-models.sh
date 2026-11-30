#!/bin/bash

# =============================================================================
# Ollama 모델 다운로드 스크립트 (64GB RAM 환경 최적화)
# =============================================================================
# Docker 환경에서 필요한 Ollama 모델들을 다운로드합니다.
# GPU 프로필에 따라 올바른 Ollama 컨테이너를 자동 감지합니다.
# docker exec 실패 시 자동으로 HTTP API 모드로 전환합니다.
#
# 사용법:
#   ./scripts/pull-ollama-models.sh              # 필수 모델 다운로드
#   ./scripts/pull-ollama-models.sh --all         # 필수 + 선택 모델
#   ./scripts/pull-ollama-models.sh --model NAME  # 특정 모델만 다운로드
#   ./scripts/pull-ollama-models.sh --api-only    # Ollama API로 다운로드 (exec 불필요)
# =============================================================================

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"

source "$PROJECT_ROOT/.env" 2>/dev/null || true

echo "🚀 Ollama 모델 다운로드 시작..."
echo ""

# =============================================================================
# docker exec 사용 가능 여부 검사
# /tmp 용량 부족 등 OCI runtime 오류를 사전 감지
# =============================================================================
test_docker_exec() {
    local container="$1"
    local result
    result=$(docker exec "$container" echo "ok" 2>&1)
    if echo "$result" | grep -qi "OCI runtime\|no space left\|permission denied\|not running\|Error"; then
        echo "$result"
        return 1
    fi
    if [ "$result" = "ok" ]; then
        return 0
    fi
    return 1
}

# =============================================================================
# Ollama 컨테이너 자동 감지 (setup 컨테이너 제외)
# =============================================================================
detect_ollama_container() {
    local containers
    containers=$(docker ps --format '{{.Names}}' 2>/dev/null | grep -E 'ollama' | grep -v 'setup' || true)

    if [ -z "$containers" ]; then
        echo ""
        return
    fi

    echo "$containers" | head -n 1
}

detect_ollama_api_url() {
    local ollama_port="${OLLAMA_PORT:-11440}"
    echo "http://localhost:${ollama_port}"
}

detect_ollama_cmd() {
    local container="$1"

    if [ -z "$container" ]; then
        echo ""
        return
    fi

    if docker exec "$container" which ollama > /dev/null 2>&1; then
        echo "ollama"
        return
    fi

    for path in /usr/local/bin/ollama /usr/bin/ollama /opt/ollama/ollama /root/ollama; do
        if docker exec "$container" test -f "$path" 2>/dev/null; then
            echo "$path"
            return
        fi
    done

    echo ""
}

# =============================================================================
# API 기반 다운로드 (docker exec 불필요, 안정적)
# =============================================================================
pull_via_api() {
    local api_url="$1"
    local model="$2"

    echo "📥 [API] 다운로드 중: $model"

    if ! curl -sf "${api_url}/api/tags" > /dev/null 2>&1; then
        echo "❌ Ollama API 연결 실패: $api_url"
        return 1
    fi

    local existing
    existing=$(curl -sf "${api_url}/api/tags" 2>/dev/null)
    if echo "$existing" | grep -q "\"name\":\"${model}\""; then
        echo "✅ $model 이미 설치됨"
        return 0
    fi

    echo "   다운로드 시작 (시간이 걸릴 수 있습니다)..."

    local response
    response=$(curl -s --max-time 7200 -X POST "${api_url}/api/pull" \
        -H "Content-Type: application/json" \
        -d "{\"name\":\"${model}\",\"stream\":false}" 2>&1)

    if echo "$response" | grep -q '"status":"success"'; then
        echo "✅ $model 다운로드 완료"
        return 0
    elif echo "$response" | grep -q '"error"'; then
        local error
        error=$(echo "$response" | grep -o '"error":"[^"]*"' | head -1 | cut -d'"' -f4)
        echo "❌ 다운로드 실패: $error"
        return 1
    else
        local last_status
        last_status=$(echo "$response" | tail -1)
        if echo "$last_status" | grep -qE 'pulling|verifying|writing|success'; then
            echo "✅ $model 다운로드 완료"
            return 0
        fi
        echo "⚠️ 다운로드 결과 불확실 - 설치 여부 확인 중..."
        sleep 2
        existing=$(curl -sf "${api_url}/api/tags" 2>/dev/null)
        if echo "$existing" | grep -q "\"name\":\"${model}\""; then
            echo "✅ $model 확인됨 (설치 완료)"
            return 0
        fi
        echo "❌ $model 설치되지 않음"
        return 1
    fi
}

# =============================================================================
# docker exec 기반 다운로드 (실패 시 API로 자동 전환)
# =============================================================================
pull_via_exec() {
    local container="$1"
    local ollama_cmd="$2"
    local model="$3"
    local api_url="$4"

    echo "📥 [EXEC] 다운로드 중: $model"
    echo "   (모델 크기에 따라 수 분~수십 분이 소요될 수 있습니다)"

    local output
    output=$(docker exec "$container" $ollama_cmd pull "$model" 2>&1)
    local exit_code=$?

    if [ $exit_code -eq 0 ]; then
        echo "✅ $model 다운로드 완료"
        return 0
    fi

    if echo "$output" | grep -qi "OCI runtime\|no space left\|cannot exec"; then
        echo "⚠️  docker exec 실패 (시스템 문제) → API 모드로 자동 전환"
        FORCE_API_MODE=true
        pull_via_api "$api_url" "$model"
        return $?
    fi

    echo "❌ $model 다운로드 실패: $output"
    return 1
}

# =============================================================================
# 모델 목록
# =============================================================================
ESSENTIAL_MODELS=(
    "qwen2.5:32b-instruct"
    "phi4:14b"
    "qwen2.5:7b-instruct"
    "qwen2.5:3b-instruct"
    "nomic-embed-text:latest"
)

OPTIONAL_MODELS=(
    "llama3.3:70b-q4_0"
    "deepseek-r1:8b"
    "mistral:7b"
)

# =============================================================================
# 메인 로직
# =============================================================================
USE_API_ONLY=false
FORCE_API_MODE=false
DOWNLOAD_ALL=false
SINGLE_MODEL=""

while [[ $# -gt 0 ]]; do
    case "$1" in
        --api-only)  USE_API_ONLY=true; shift ;;
        --all)       DOWNLOAD_ALL=true; shift ;;
        --model)     SINGLE_MODEL="$2"; shift 2 ;;
        *)           shift ;;
    esac
done

OLLAMA_CONTAINER=$(detect_ollama_container)
OLLAMA_API_URL=$(detect_ollama_api_url)
OLLAMA_CMD=""

if [ -n "$OLLAMA_CONTAINER" ]; then
    echo "✅ Ollama 컨테이너 감지: $OLLAMA_CONTAINER"

    if [ "$USE_API_ONLY" != "true" ]; then
        echo "   docker exec 사용 가능 여부 확인 중..."
        exec_test_output=$(test_docker_exec "$OLLAMA_CONTAINER" 2>&1)
        if [ $? -ne 0 ]; then
            echo "⚠️  docker exec 사용 불가 → API 모드로 전환"
            if echo "$exec_test_output" | grep -qi "no space left"; then
                echo "   원인: /tmp 디스크 공간 부족"
                echo "   해결: sudo mount -o remount,size=2G /tmp 또는 /tmp 정리"
            fi
            echo ""
            USE_API_ONLY=true
        else
            OLLAMA_CMD=$(detect_ollama_cmd "$OLLAMA_CONTAINER")
            if [ -n "$OLLAMA_CMD" ]; then
                echo "✅ Ollama 명령어: $OLLAMA_CMD"
            else
                echo "ℹ️  컨테이너에 ollama CLI 없음 → API 모드로 전환"
                USE_API_ONLY=true
            fi
        fi
    fi
else
    echo "ℹ️  Ollama 컨테이너 미감지 → API 모드로 시도"
    USE_API_ONLY=true
fi

echo "🔗 Ollama API: $OLLAMA_API_URL"
if [ "$USE_API_ONLY" = "true" ]; then
    echo "📡 다운로드 방식: HTTP API (안정적, docker exec 불필요)"
else
    echo "📡 다운로드 방식: docker exec (직접 실행)"
fi
echo ""

if ! curl -sf "${OLLAMA_API_URL}/api/tags" > /dev/null 2>&1; then
    echo "❌ Ollama 서버에 연결할 수 없습니다: $OLLAMA_API_URL"
    echo ""
    echo "확인사항:"
    echo "  1. Ollama 컨테이너가 실행 중인지 확인: docker ps | grep ollama"
    echo "  2. 포트 매핑 확인: OLLAMA_PORT=${OLLAMA_PORT:-11440}"
    echo "  3. 직접 테스트: curl ${OLLAMA_API_URL}/api/tags"
    echo ""
    echo "Intel GPU 환경에서는 컨테이너 시작에 시간이 걸릴 수 있습니다."
    echo "잠시 후 다시 시도해 주세요."
    exit 1
fi

echo "✅ Ollama 서버 연결 성공"
echo ""

# 현재 설치된 모델 확인
INSTALLED_MODELS=$(curl -sf "${OLLAMA_API_URL}/api/tags" 2>/dev/null | grep -o '"name":"[^"]*"' | sed 's/"name":"//;s/"//' || echo "")
if [ -n "$INSTALLED_MODELS" ]; then
    echo "📋 현재 설치된 모델:"
    echo "$INSTALLED_MODELS" | while read -r name; do
        echo "   ✅ $name"
    done
    echo ""
fi

do_pull() {
    local model="$1"
    if [ "$USE_API_ONLY" = "true" ] || [ "$FORCE_API_MODE" = "true" ]; then
        pull_via_api "$OLLAMA_API_URL" "$model"
    else
        pull_via_exec "$OLLAMA_CONTAINER" "$OLLAMA_CMD" "$model" "$OLLAMA_API_URL"
    fi
}

if [ -n "$SINGLE_MODEL" ]; then
    echo "📦 단일 모델 다운로드: $SINGLE_MODEL"
    echo ""
    do_pull "$SINGLE_MODEL"
else
    echo "📦 필수 모델 다운로드 시작..."
    echo "   예상 용량: 약 36GB"
    echo ""

    FAILED=()
    SUCCESS=()
    SKIPPED=()
    for model in "${ESSENTIAL_MODELS[@]}"; do
        if echo "$INSTALLED_MODELS" | grep -q "^${model}$"; then
            echo "✅ $model 이미 설치됨 (건너뜀)"
            SKIPPED+=("$model")
        elif do_pull "$model"; then
            SUCCESS+=("$model")
        else
            FAILED+=("$model")
        fi
        echo ""
    done

    echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
    echo "📊 필수 모델 다운로드 결과"
    echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
    [ ${#SUCCESS[@]} -gt 0 ] && echo "  ✅ 성공: ${SUCCESS[*]}"
    [ ${#SKIPPED[@]} -gt 0 ] && echo "  ⏭️  건너뜀 (이미 설치): ${SKIPPED[*]}"
    if [ ${#FAILED[@]} -gt 0 ]; then
        echo "  ❌ 실패: ${FAILED[*]}"
        echo ""
        echo "  재시도 방법:"
        echo "    ./scripts/pull-ollama-models.sh --api-only"
        echo "    (각 모델 개별) ./scripts/pull-ollama-models.sh --model <이름>"
    fi
    echo ""

    if [ "$DOWNLOAD_ALL" = "true" ]; then
        echo "📦 선택 모델 다운로드 시작..."
        for model in "${OPTIONAL_MODELS[@]}"; do
            if echo "$INSTALLED_MODELS" | grep -q "^${model}$"; then
                echo "✅ $model 이미 설치됨 (건너뜀)"
            else
                do_pull "$model" || true
            fi
            echo ""
        done
    else
        read -p "📌 선택 모델(70B 등)도 다운로드하시겠습니까? (y/N): " answer
        if [[ "$answer" =~ ^[Yy]$ ]]; then
            echo ""
            echo "📦 선택 모델 다운로드 시작..."
            for model in "${OPTIONAL_MODELS[@]}"; do
                do_pull "$model" || true
                echo ""
            done
        fi
    fi
fi

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "📊 최종 설치된 모델 목록"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
curl -sf "${OLLAMA_API_URL}/api/tags" 2>/dev/null | \
    grep -o '"name":"[^"]*"' | sed 's/"name":"//;s/"//' | \
    while read -r name; do
        echo "   ✅ $name"
    done
echo ""

echo "🔄 애플리케이션 DB와 모델 동기화 시도..."
APP_URL="${APP_URL:-http://localhost:${APP_PORT:-37700}}"

SYNC_RESULT=$(curl -s -X POST "${APP_URL}/api/models/sync" -H "Content-Type: application/json" 2>/dev/null)

if [ $? -eq 0 ] && echo "$SYNC_RESULT" | grep -q '"success":true'; then
    ADDED=$(echo "$SYNC_RESULT" | grep -o '"added":[0-9]*' | grep -o '[0-9]*')
    UPDATED=$(echo "$SYNC_RESULT" | grep -o '"updated":[0-9]*' | grep -o '[0-9]*')
    echo "✅ DB 동기화 완료: ${ADDED:-0}개 추가, ${UPDATED:-0}개 업데이트"
else
    echo "⚠️  DB 동기화 실패 또는 서버 미실행"
    echo "   → 서버 시작 후 Admin 패널에서 '모델 동기화' 버튼을 클릭하세요."
fi

echo ""
echo "✨ 이제 애플리케이션에서 로컬 AI 모델을 사용할 수 있습니다!"
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "📋 모델 용도 가이드"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "🏆 필수 모델:"
echo "   qwen2.5:32b-instruct    → 한국어 메인 모델 (분석/대화)"
echo "   phi4:14b                → 통계/수학 추론 (2024.12 최신)"
echo "   qwen2.5:7b-instruct     → 범용 빠른 응답"
echo "   qwen2.5:3b-instruct     → 의도 분류/경량 작업"
echo "   nomic-embed-text        → RAG 임베딩 (문서 검색)"
echo ""
echo "🔧 선택 모델:"
echo "   llama3.3:70b-q4_0       → 최고 성능 (메모리 많이 사용)"
echo "   deepseek-r1:8b          → 복잡한 논리 추론"
echo "   mistral:7b              → 안정적인 범용 모델"
echo ""
echo "💡 문제 해결:"
echo "   /tmp 공간 부족:  sudo mount -o remount,size=2G /tmp"
echo "   API 모드 강제:   ./scripts/pull-ollama-models.sh --api-only"
echo "   디스크 공간:     df -h /tmp && df -h /"
echo ""
