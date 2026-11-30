#!/bin/bash
# Ollama 모델 자동 다운로드 스크립트
# 사용법: ./scripts/download-models.sh [cpu|gpu]

set -e

# 색상 정의
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Docker Compose 명령어 자동 감지 (v2 플러그인 우선)
detect_compose() {
    if docker compose version > /dev/null 2>&1; then
        echo "docker compose"
    elif command -v docker-compose > /dev/null 2>&1; then
        echo "docker-compose"
    else
        echo ""
    fi
}
COMPOSE_CMD=$(detect_compose)

# Ollama 호스트 설정
OLLAMA_HOST="${OLLAMA_HOST:-http://localhost:11434}"
MODE="${1:-cpu}"

echo -e "${BLUE}================================================${NC}"
echo -e "${BLUE}   Ollama 모델 자동 다운로드 스크립트${NC}"
echo -e "${BLUE}================================================${NC}"
echo -e "모드: ${GREEN}${MODE}${NC}"
echo -e "Ollama 호스트: ${YELLOW}${OLLAMA_HOST}${NC}\n"

# Ollama 서버 연결 확인
check_ollama() {
    echo -e "${YELLOW}🔍 Ollama 서버 연결 확인 중...${NC}"
    if ! curl -s "${OLLAMA_HOST}/api/tags" > /dev/null 2>&1; then
        echo -e "${RED}❌ Ollama 서버에 연결할 수 없습니다.${NC}"
        if [ -n "$COMPOSE_CMD" ]; then
            echo -e "${YELLOW}💡 Docker Compose로 Ollama 시작:${NC}"
            echo -e "   $COMPOSE_CMD up -d ollama"
        else
            echo -e "${YELLOW}💡 Ollama를 먼저 시작하세요:${NC}"
            echo -e "   ollama serve"
        fi
        exit 1
    fi
    echo -e "${GREEN}✅ Ollama 서버 연결됨${NC}\n"
}

# 모델 존재 여부 확인
model_exists() {
    local model_name=$1
    curl -s "${OLLAMA_HOST}/api/tags" | grep -q "\"name\":\"${model_name}\""
}

# 모델 다운로드
download_model() {
    local model_name=$1
    local display_name=$2
    
    if model_exists "$model_name"; then
        echo -e "${GREEN}✅ ${display_name} 이미 설치됨${NC}"
        return 0
    fi
    
    echo -e "${YELLOW}📥 ${display_name} 다운로드 중...${NC}"
    echo -e "${BLUE}   모델: ${model_name}${NC}"
    
    # 임시 파일로 출력 저장 (파이프라인 exit status 문제 해결)
    local tmp_output=$(mktemp)
    local curl_exit_code=0
    
    # 다운로드 실행 및 오류 검출
    curl -s -X POST "${OLLAMA_HOST}/api/pull" \
        -H "Content-Type: application/json" \
        -d "{\"name\":\"${model_name}\"}" \
        -w "\n__CURL_EXIT__:%{http_code}" > "$tmp_output"
    curl_exit_code=$?
    
    # HTTP 상태 코드 추출
    local http_code=$(tail -n 1 "$tmp_output" | grep -o '[0-9]*$')
    
    # curl 실행 실패 검사
    if [ $curl_exit_code -ne 0 ]; then
        echo -e "\n${RED}❌ ${display_name} 다운로드 실패 (curl error: $curl_exit_code)${NC}\n"
        rm -f "$tmp_output"
        return 1
    fi
    
    # HTTP 오류 검사
    if [ -n "$http_code" ] && [ "$http_code" -ge 400 ]; then
        echo -e "\n${RED}❌ ${display_name} 다운로드 실패 (HTTP $http_code)${NC}\n"
        rm -f "$tmp_output"
        return 1
    fi
    
    # 진행 상태 표시
    while IFS= read -r line; do
        if echo "$line" | grep -q '"status"'; then
            status=$(echo "$line" | grep -o '"status":"[^"]*"' | cut -d'"' -f4)
            echo -ne "\r   📊 상태: ${status}                    "
        fi
        # 오류 메시지 검출
        if echo "$line" | grep -q '"error"'; then
            error=$(echo "$line" | grep -o '"error":"[^"]*"' | cut -d'"' -f4)
            echo -e "\n${RED}❌ 오류: ${error}${NC}\n"
            rm -f "$tmp_output"
            return 1
        fi
    done < <(head -n -1 "$tmp_output")
    
    rm -f "$tmp_output"
    echo -e "\n${GREEN}✅ ${display_name} 다운로드 완료${NC}\n"
    return 0
}

# 모델 목록 조회
list_models() {
    echo -e "${BLUE}📋 설치된 모델 목록:${NC}"
    curl -s "${OLLAMA_HOST}/api/tags" | \
        grep -o '"name":"[^"]*"' | \
        cut -d'"' -f4 | \
        while read -r model; do
            echo -e "   - ${GREEN}${model}${NC}"
        done
    echo ""
}

# Ollama 서버 확인
check_ollama

# CPU 모드 모델 다운로드
if [ "$MODE" = "cpu" ]; then
    echo -e "${BLUE}🖥️  CPU 최적화 모델 다운로드${NC}\n"
    
    # 1. Qwen2.5 1.5B (경량, CPU 권장)
    download_model "qwen2.5:1.5b-instruct" "Qwen2.5 1.5B (경량 범용)"
    
    # 2. Qwen2.5 3B (범용)
    download_model "qwen2.5:3b-instruct" "Qwen2.5 3B (범용 대화)"
    
    # 3. Phi-2 2.7B (통계 분석)
    download_model "phi:2.7b" "Phi-2 2.7B (통계 분석)"
    
    # 4. Embedding 모델
    download_model "nomic-embed-text:latest" "Nomic Embed (임베딩)"
    
    echo -e "${YELLOW}ℹ️  한국어 지원: Qwen2.5 모델이 한국어를 우수하게 지원합니다.${NC}"

# GPU 모드 모델 다운로드
elif [ "$MODE" = "gpu" ]; then
    echo -e "${BLUE}🚀 GPU 최적화 모델 다운로드${NC}\n"
    
    # GPU 환경에서는 더 큰 모델 권장
    download_model "qwen2.5:3b-instruct" "Qwen2.5 3B (범용 대화)"
    download_model "qwen2.5:7b-instruct" "Qwen2.5 7B (고성능)"
    download_model "phi:2.7b" "Phi-2 2.7B (통계 분석)"
    download_model "nomic-embed-text:latest" "Nomic Embed (임베딩)"
    
    echo -e "${YELLOW}ℹ️  한국어 지원: Qwen2.5 모델이 한국어를 우수하게 지원합니다.${NC}"

else
    echo -e "${RED}❌ 잘못된 모드: ${MODE}${NC}"
    echo -e "사용법: $0 [cpu|gpu]"
    exit 1
fi

# 최종 설치 목록 표시
echo -e "${GREEN}================================================${NC}"
echo -e "${GREEN}   모델 다운로드 완료!${NC}"
echo -e "${GREEN}================================================${NC}\n"
list_models

# 디스크 사용량 확인 (Docker 환경 고려)
if command -v du &> /dev/null; then
    echo -e "${BLUE}💾 Ollama 데이터 디스크 사용량:${NC}"
    
    # Docker 환경 감지
    if [ -f "/.dockerenv" ] || grep -q docker /proc/1/cgroup 2>/dev/null; then
        echo -e "   ${YELLOW}Docker 환경에서 실행 중 - 컨테이너 내부에서 확인하세요${NC}"
    # Ollama가 외부 서버로 실행 중인지 확인
    elif [ "$OLLAMA_HOST" != "http://localhost:11434" ]; then
        echo -e "   ${YELLOW}외부 Ollama 서버 사용 중 (${OLLAMA_HOST})${NC}"
    # 로컬 디렉토리 확인
    elif [ -d "/root/.ollama" ]; then
        du -sh /root/.ollama 2>/dev/null || echo "   권한 없음"
    elif [ -d "$HOME/.ollama" ]; then
        du -sh "$HOME/.ollama"
    else
        echo -e "   ${YELLOW}Ollama가 Docker 또는 외부 서버로 실행 중${NC}"
    fi
    echo ""
fi

echo -e "${GREEN}✅ 모든 모델이 성공적으로 다운로드되었습니다!${NC}"
echo -e "${YELLOW}💡 애플리케이션 시작: npm run dev${NC}"
if [ -n "$COMPOSE_CMD" ]; then
    echo -e "${YELLOW}💡 Docker 전체 시작: $COMPOSE_CMD up -d${NC}"
else
    echo -e "${YELLOW}💡 애플리케이션 시작: npm run dev${NC}"
fi
