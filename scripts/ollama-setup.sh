#!/bin/sh
# =============================================================================
# Ollama 모델 자동 설치 스크립트 (Docker Compose 통합용)
# =============================================================================
# docker-compose.yml의 ollama-setup 서비스에서 사용
# Ollama 서비스가 준비되면 자동으로 필수 모델을 다운로드합니다.
# POSIX sh 호환 (BusyBox ash 지원)
# =============================================================================

set -e

echo "🚀 Ollama 모델 자동 설치 시작..."
echo ""

# 환경 변수 (docker-compose.yml에서 전달)
OLLAMA_HOST="${OLLAMA_HOST:-http://ollama:11434}"
AUTO_DOWNLOAD_MODELS="${AUTO_DOWNLOAD_MODELS:-true}"
DOWNLOAD_OPTIONAL_MODELS="${DOWNLOAD_OPTIONAL_MODELS:-false}"

# 자동 다운로드가 비활성화된 경우 종료
if [ "$AUTO_DOWNLOAD_MODELS" != "true" ]; then
    echo "ℹ️  AUTO_DOWNLOAD_MODELS=false - 모델 자동 다운로드 건너뜀"
    echo "   수동 다운로드: ./scripts/pull-ollama-models.sh"
    exit 0
fi

# Ollama 서버 대기 함수
wait_for_ollama() {
    echo "⏳ Ollama 서버 준비 대기 중... (최대 10분)"
    max_attempts=120
    attempt=1
    
    while [ $attempt -le $max_attempts ]; do
        if curl -sf "${OLLAMA_HOST}/api/tags" > /dev/null 2>&1; then
            echo "✅ Ollama 서버 준비 완료 ($((attempt * 5))초 소요)"
            return 0
        fi
        if [ $((attempt % 12)) -eq 0 ]; then
            echo "   대기 중... ($((attempt * 5))초 / 600초)"
        fi
        sleep 5
        attempt=$((attempt + 1))
    done
    
    echo "❌ Ollama 서버 연결 실패 (10분 타임아웃)"
    echo "   확인: Ollama 컨테이너 로그를 점검하세요"
    exit 1
}

# 모델 다운로드 함수
download_model() {
    model_name=$1
    model_desc=$2
    
    echo ""
    echo "📥 다운로드 중: $model_desc ($model_name)"
    
    # 이미 설치된 모델 확인
    if curl -s "${OLLAMA_HOST}/api/tags" | grep -q "\"name\":\"${model_name}\""; then
        echo "✅ $model_name 이미 설치됨"
        return 0
    fi
    
    # 모델 다운로드 (동기식 - 완료까지 대기)
    echo "   다운로드 시작 (시간이 걸릴 수 있습니다)..."
    
    # 임시 파일에 출력 저장
    tmp_file="/tmp/ollama_pull_$$_$(echo "$model_name" | tr ':/' '__').log"
    
    # curl로 다운로드 실행 (출력을 파일에 저장)
    if curl -s -X POST "${OLLAMA_HOST}/api/pull" \
        -H "Content-Type: application/json" \
        -d "{\"name\":\"${model_name}\"}" > "$tmp_file" 2>&1; then
        
        # 결과 확인
        if grep -q '"status":"success"' "$tmp_file" 2>/dev/null; then
            echo "✅ $model_name 다운로드 완료"
            rm -f "$tmp_file"
            return 0
        elif grep -q '"error"' "$tmp_file" 2>/dev/null; then
            error=$(grep -o '"error":"[^"]*"' "$tmp_file" | head -1 | cut -d'"' -f4)
            echo "❌ 다운로드 실패: ${error}"
            rm -f "$tmp_file"
            return 1
        else
            # 스트리밍 완료 - 마지막 상태 확인
            last_status=$(tail -1 "$tmp_file" 2>/dev/null | grep -o '"status":"[^"]*"' | cut -d'"' -f4)
            if [ "$last_status" = "success" ]; then
                echo "✅ $model_name 다운로드 완료"
                rm -f "$tmp_file"
                return 0
            fi
            
            # 다운로드 후 모델 존재 확인
            sleep 2
            if curl -s "${OLLAMA_HOST}/api/tags" | grep -q "\"name\":\"${model_name}\""; then
                echo "✅ $model_name 다운로드 완료 (확인됨)"
                rm -f "$tmp_file"
                return 0
            fi
            
            echo "⚠️  다운로드 상태 불확실 - 계속 진행"
            rm -f "$tmp_file"
            return 0
        fi
    else
        echo "❌ 네트워크 오류"
        rm -f "$tmp_file"
        return 1
    fi
}

# 앱 DB와 동기화
sync_with_app() {
    app_url="${APP_URL:-http://app:5000}"
    echo ""
    echo "🔄 애플리케이션 DB와 모델 동기화 시도..."
    
    # 앱 서버 대기 (최대 30초)
    max_attempts=6
    attempt=1
    
    while [ $attempt -le $max_attempts ]; do
        if curl -s "${app_url}/api/models" > /dev/null 2>&1; then
            break
        fi
        echo "   앱 서버 대기 중... ($attempt/$max_attempts)"
        sleep 5
        attempt=$((attempt + 1))
    done
    
    # 동기화 API 호출
    sync_result=$(curl -s -X POST "${app_url}/api/models/sync" \
        -H "Content-Type: application/json" 2>/dev/null || echo "")
    
    if echo "$sync_result" | grep -q '"success":true'; then
        added=$(echo "$sync_result" | grep -o '"added":[0-9]*' | grep -o '[0-9]*' || echo "0")
        updated=$(echo "$sync_result" | grep -o '"updated":[0-9]*' | grep -o '[0-9]*' || echo "0")
        echo "✅ DB 동기화 완료: ${added}개 추가, ${updated}개 업데이트"
    else
        echo "⚠️  DB 동기화 건너뜀 (앱 서버 미실행 또는 오류)"
    fi
}

# 모델 목록 결정 (MODEL_LIST 환경변수 우선, 없으면 SYSTEM_TIER로 결정)
determine_models_by_tier() {
    if [ -n "${MODEL_LIST:-}" ]; then
        ESSENTIAL_MODELS="$MODEL_LIST"
        return
    fi

    SYSTEM_TIER="${SYSTEM_TIER:-ultra}"
    
    case "$SYSTEM_TIER" in
        enterprise|ultra)
            ESSENTIAL_MODELS="qwen2.5:32b-instruct phi4:14b qwen2.5:7b-instruct qwen2.5:3b-instruct nomic-embed-text:latest"
            ;;
        high)
            ESSENTIAL_MODELS="phi4:14b qwen2.5:7b-instruct qwen2.5:3b-instruct nomic-embed-text:latest"
            ;;
        medium)
            ESSENTIAL_MODELS="qwen2.5:7b-instruct qwen2.5:3b-instruct nomic-embed-text:latest"
            ;;
        low)
            ESSENTIAL_MODELS="qwen2.5:3b-instruct nomic-embed-text:latest"
            ;;
        *)
            ESSENTIAL_MODELS="qwen2.5:7b-instruct qwen2.5:3b-instruct nomic-embed-text:latest"
            ;;
    esac
}

get_model_desc() {
    case "$1" in
        "qwen2.5:32b-instruct")    echo "Qwen 2.5 32B (한국어 메인)" ;;
        "phi4:14b")                echo "Phi-4 14B (통계/수학 추론)" ;;
        "qwen2.5:7b-instruct")     echo "Qwen 2.5 7B (범용)" ;;
        "qwen2.5:3b-instruct")     echo "Qwen 2.5 3B (의도 분류)" ;;
        "nomic-embed-text:latest") echo "Nomic Embed (RAG 임베딩)" ;;
        "llama3.3:70b-q4_0")      echo "Llama 3.3 70B (최고 성능)" ;;
        "deepseek-r1:8b")         echo "DeepSeek R1 8B (추론 특화)" ;;
        "mistral:7b")             echo "Mistral 7B (범용 경량)" ;;
        *)                        echo "$1" ;;
    esac
}

# 메인 로직
main() {
    # Ollama 서버 대기
    wait_for_ollama
    
    # 시스템 티어에 따른 모델 목록 결정
    determine_models_by_tier
    
    echo ""
    echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
    echo "📦 필수 모델 다운로드 (시스템 티어: ${SYSTEM_TIER})"
    echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
    
    for model in $ESSENTIAL_MODELS; do
        download_model "$model" "$(get_model_desc "$model")" || true
    done
    
    # 선택 모델 다운로드 (환경변수로 활성화)
    if [ "$DOWNLOAD_OPTIONAL_MODELS" = "true" ]; then
        echo ""
        echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
        echo "📦 선택 모델 다운로드"
        echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
        
        download_model "llama3.3:70b-q4_0" "Llama 3.3 70B (최고 성능)" || true
        download_model "deepseek-r1:8b" "DeepSeek R1 8B (추론 특화)" || true
        download_model "mistral:7b" "Mistral 7B (범용 경량)" || true
    fi
    
    # 설치된 모델 목록 출력
    echo ""
    echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
    echo "📊 설치된 모델 목록"
    echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
    curl -s "${OLLAMA_HOST}/api/tags" | grep -o '"name":"[^"]*"' | cut -d'"' -f4 | while read model; do
        echo "   ✅ $model"
    done
    
    # 앱 DB와 동기화
    sync_with_app
    
    echo ""
    echo "🎉 Ollama 모델 설치 완료!"
    echo ""
}

main "$@"
