#!/bin/bash
# detect-resources.sh - 시스템 자원 자동 감지 스크립트
# AI 빅데이터 분석 플랫폼을 위한 최적 설정값 계산

set -e

# 스크립트 디렉토리와 프로젝트 루트 확인
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"

# 색상 정의
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

echo -e "${BLUE}╔══════════════════════════════════════════════════════════════╗${NC}"
echo -e "${BLUE}║       시스템 자원 감지 및 최적화 설정 생성 스크립트         ║${NC}"
echo -e "${BLUE}╚══════════════════════════════════════════════════════════════╝${NC}"
echo ""

# ============================================================================
# CPU 감지
# ============================================================================
detect_cpu() {
    echo -e "${YELLOW}[1/6] CPU 정보 감지 중...${NC}"
    
    if [ -f /proc/cpuinfo ]; then
        CPU_CORES=$(grep -c ^processor /proc/cpuinfo 2>/dev/null || echo 4)
        CPU_MODEL=$(grep "model name" /proc/cpuinfo | head -1 | cut -d: -f2 | xargs || echo "Unknown")
    elif command -v sysctl &> /dev/null; then
        CPU_CORES=$(sysctl -n hw.ncpu 2>/dev/null || echo 4)
        CPU_MODEL=$(sysctl -n machdep.cpu.brand_string 2>/dev/null || echo "Unknown")
    else
        CPU_CORES=4
        CPU_MODEL="Unknown"
    fi
    
    echo -e "   CPU 모델: ${GREEN}${CPU_MODEL}${NC}"
    echo -e "   CPU 코어: ${GREEN}${CPU_CORES}${NC}"
    
    # Ollama 스레드 수 계산 (코어의 75% 사용, 최소 2, 최대 16)
    OLLAMA_THREADS=$((CPU_CORES * 3 / 4))
    [ $OLLAMA_THREADS -lt 2 ] && OLLAMA_THREADS=2
    [ $OLLAMA_THREADS -gt 16 ] && OLLAMA_THREADS=16
    
    # 동시 추론 수 계산 (코어 / 4, 최소 1, 최대 8)
    OLLAMA_CONCURRENT=$((CPU_CORES / 4))
    [ $OLLAMA_CONCURRENT -lt 1 ] && OLLAMA_CONCURRENT=1
    [ $OLLAMA_CONCURRENT -gt 8 ] && OLLAMA_CONCURRENT=8
    
    echo -e "   Ollama 스레드: ${GREEN}${OLLAMA_THREADS}${NC}"
    echo -e "   동시 추론 수: ${GREEN}${OLLAMA_CONCURRENT}${NC}"
}

# ============================================================================
# RAM 감지
# ============================================================================
detect_ram() {
    echo -e "${YELLOW}[2/6] RAM 정보 감지 중...${NC}"
    
    if [ -f /proc/meminfo ]; then
        RAM_KB=$(grep MemTotal /proc/meminfo | awk '{print $2}')
        RAM_GB=$((RAM_KB / 1024 / 1024))
    elif command -v sysctl &> /dev/null; then
        RAM_BYTES=$(sysctl -n hw.memsize 2>/dev/null || echo 0)
        RAM_GB=$((RAM_BYTES / 1024 / 1024 / 1024))
    else
        RAM_GB=8
    fi
    
    echo -e "   총 RAM: ${GREEN}${RAM_GB}GB${NC}"
    
    # 시스템 티어 결정
    if [ $RAM_GB -ge 64 ]; then
        SYSTEM_TIER="ultra"
        OLLAMA_CONTEXT=16384
        OLLAMA_BATCH=2048
        POSTGRES_SHARED_BUFFERS="8GB"
        POSTGRES_WORK_MEM="512MB"
        NODE_MAX_MEMORY=8192
        PYTHON_MEMORY_LIMIT="16G"
    elif [ $RAM_GB -ge 32 ]; then
        SYSTEM_TIER="high"
        OLLAMA_CONTEXT=8192
        OLLAMA_BATCH=1024
        POSTGRES_SHARED_BUFFERS="4GB"
        POSTGRES_WORK_MEM="256MB"
        NODE_MAX_MEMORY=4096
        PYTHON_MEMORY_LIMIT="8G"
    elif [ $RAM_GB -ge 16 ]; then
        SYSTEM_TIER="medium"
        OLLAMA_CONTEXT=4096
        OLLAMA_BATCH=512
        POSTGRES_SHARED_BUFFERS="2GB"
        POSTGRES_WORK_MEM="128MB"
        NODE_MAX_MEMORY=2048
        PYTHON_MEMORY_LIMIT="4G"
    else
        SYSTEM_TIER="low"
        OLLAMA_CONTEXT=2048
        OLLAMA_BATCH=256
        POSTGRES_SHARED_BUFFERS="512MB"
        POSTGRES_WORK_MEM="64MB"
        NODE_MAX_MEMORY=1024
        PYTHON_MEMORY_LIMIT="2G"
    fi
    
    echo -e "   시스템 티어: ${GREEN}${SYSTEM_TIER}${NC}"
}

# ============================================================================
# GPU 감지
# ============================================================================
detect_gpu() {
    echo -e "${YELLOW}[3/6] GPU 정보 감지 중...${NC}"
    
    GPU_TYPE="none"
    GPU_NAME="None"
    GPU_MEMORY="0"
    GPU_LAYERS=0
    OLLAMA_IMAGE="ollama/ollama:latest"
    
    # NVIDIA GPU 감지
    if command -v nvidia-smi &> /dev/null; then
        GPU_INFO=$(nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits 2>/dev/null || echo "")
        if [ -n "$GPU_INFO" ]; then
            GPU_TYPE="nvidia"
            GPU_NAME=$(echo "$GPU_INFO" | head -1 | cut -d, -f1 | xargs)
            GPU_MEMORY=$(echo "$GPU_INFO" | head -1 | cut -d, -f2 | xargs)
            OLLAMA_IMAGE="ollama/ollama:latest"
            
            # GPU 메모리에 따른 레이어 수 계산
            if [ $GPU_MEMORY -ge 24000 ]; then
                GPU_LAYERS=99  # 전체 모델 GPU 로드
            elif [ $GPU_MEMORY -ge 16000 ]; then
                GPU_LAYERS=40
            elif [ $GPU_MEMORY -ge 12000 ]; then
                GPU_LAYERS=32
            elif [ $GPU_MEMORY -ge 8000 ]; then
                GPU_LAYERS=24
            elif [ $GPU_MEMORY -ge 6000 ]; then
                GPU_LAYERS=16
            else
                GPU_LAYERS=8
            fi
        fi
    fi
    
    # Intel GPU 감지 (Arc, Iris 등)
    if [ "$GPU_TYPE" = "none" ] && command -v xpu-smi &> /dev/null; then
        GPU_TYPE="intel"
        GPU_NAME=$(xpu-smi discovery 2>/dev/null | grep -i "Device Name" | head -1 | cut -d: -f2 | xargs || echo "Intel GPU")
        OLLAMA_IMAGE="intelanalytics/ipex-llm-inference-cpp-xpu:latest"
        GPU_LAYERS=32
    fi
    
    # AMD GPU 감지
    if [ "$GPU_TYPE" = "none" ] && command -v rocm-smi &> /dev/null; then
        GPU_TYPE="amd"
        GPU_NAME=$(rocm-smi --showproductname 2>/dev/null | grep "Card" | head -1 | cut -d: -f2 | xargs || echo "AMD GPU")
        OLLAMA_IMAGE="ollama/ollama:rocm"
        GPU_LAYERS=24
    fi
    
    # Apple Silicon 감지
    if [ "$GPU_TYPE" = "none" ] && [ "$(uname)" = "Darwin" ]; then
        CHIP_INFO=$(sysctl -n machdep.cpu.brand_string 2>/dev/null || echo "")
        if [[ "$CHIP_INFO" == *"Apple"* ]]; then
            GPU_TYPE="apple"
            GPU_NAME="Apple Silicon (Metal)"
            OLLAMA_IMAGE="ollama/ollama:latest"
            GPU_LAYERS=99  # Metal은 통합 메모리 사용
        fi
    fi
    
    # GPU 컨테이너 런타임 검증 (Docker에서 실제로 사용 가능한지 확인)
    GPU_RUNTIME_AVAILABLE="false"
    if [ "$GPU_TYPE" = "nvidia" ]; then
        # NVIDIA 컨테이너 런타임 체크
        if docker run --rm --gpus all nvidia/cuda:12.0-base nvidia-smi > /dev/null 2>&1; then
            GPU_RUNTIME_AVAILABLE="true"
            echo -e "   Docker GPU 런타임: ${GREEN}사용 가능${NC}"
        else
            echo -e "   Docker GPU 런타임: ${YELLOW}미설치 (CPU 모드로 폴백)${NC}"
            GPU_TYPE="cpu"
            GPU_LAYERS=0
            OLLAMA_IMAGE="ollama/ollama:latest"
        fi
    elif [ "$GPU_TYPE" = "intel" ] || [ "$GPU_TYPE" = "amd" ]; then
        # /dev/dri 디바이스 접근 가능 확인
        if [ -d "/dev/dri" ] && [ -r "/dev/dri/renderD128" ]; then
            GPU_RUNTIME_AVAILABLE="true"
            echo -e "   Docker GPU 런타임: ${GREEN}사용 가능${NC}"
        else
            echo -e "   Docker GPU 런타임: ${YELLOW}디바이스 접근 불가 (CPU 모드로 폴백)${NC}"
            GPU_TYPE="cpu"
            GPU_LAYERS=0
            OLLAMA_IMAGE="ollama/ollama:latest"
        fi
    elif [ "$GPU_TYPE" = "apple" ]; then
        GPU_RUNTIME_AVAILABLE="true"
        echo -e "   Metal 가속: ${GREEN}사용 가능${NC}"
    fi
    
    echo -e "   GPU 타입: ${GREEN}${GPU_TYPE}${NC}"
    echo -e "   GPU 이름: ${GREEN}${GPU_NAME}${NC}"
    [ "$GPU_MEMORY" != "0" ] && echo -e "   GPU 메모리: ${GREEN}${GPU_MEMORY}MB${NC}"
    echo -e "   GPU 레이어: ${GREEN}${GPU_LAYERS}${NC}"
    echo -e "   Ollama 이미지: ${GREEN}${OLLAMA_IMAGE}${NC}"
}

# ============================================================================
# 디스크 감지
# ============================================================================
detect_disk() {
    echo -e "${YELLOW}[4/6] 디스크 정보 감지 중...${NC}"
    
    DISK_AVAILABLE=$(df -BG . 2>/dev/null | tail -1 | awk '{print $4}' | tr -d 'G' || echo "100")
    
    echo -e "   사용 가능 공간: ${GREEN}${DISK_AVAILABLE}GB${NC}"
    
    # 권장 모델 선택
    if [ $DISK_AVAILABLE -ge 100 ]; then
        RECOMMENDED_MODEL="qwen2.5:32b-instruct"
        MODEL_TIER="large"
    elif [ $DISK_AVAILABLE -ge 50 ]; then
        RECOMMENDED_MODEL="qwen2.5:14b-instruct"
        MODEL_TIER="medium"
    elif [ $DISK_AVAILABLE -ge 20 ]; then
        RECOMMENDED_MODEL="qwen2.5:7b-instruct"
        MODEL_TIER="small"
    else
        RECOMMENDED_MODEL="qwen2.5:3b-instruct"
        MODEL_TIER="tiny"
    fi
    
    echo -e "   권장 모델: ${GREEN}${RECOMMENDED_MODEL}${NC}"
}

# ============================================================================
# 네트워크/폐쇄망 감지
# ============================================================================
detect_network() {
    echo -e "${YELLOW}[5/6] 네트워크 환경 감지 중...${NC}"
    
    # 인터넷 연결 확인
    if curl -s --connect-timeout 5 https://ollama.com > /dev/null 2>&1; then
        NETWORK_MODE="online"
        echo -e "   네트워크 모드: ${GREEN}온라인${NC}"
    else
        NETWORK_MODE="offline"
        echo -e "   네트워크 모드: ${YELLOW}오프라인/폐쇄망${NC}"
    fi
}

# ============================================================================
# 옵션 프로필 선택 (Kafka/ClickHouse, ETL)
# ============================================================================
select_optional_profiles() {
    echo -e "${YELLOW}[6/6] 선택적 프로필 설정...${NC}"
    
    # 기본값 설정
    ENABLE_STREAMING_PROFILE="false"
    ENABLE_ETL_PROFILE="false"
    
    # 환경 변수로 자동 설정 가능
    if [ "${AUTO_STREAMING:-0}" = "1" ]; then
        ENABLE_STREAMING_PROFILE="true"
        echo -e "   Streaming 프로필: ${GREEN}자동 활성화${NC}"
    elif [ "${SKIP_PROFILE_PROMPT:-0}" = "1" ]; then
        echo -e "   Streaming 프로필: ${YELLOW}건너뜀 (SKIP_PROFILE_PROMPT=1)${NC}"
    else
        # 대화형 프롬프트 (터미널에서만)
        if [ -t 0 ]; then
            echo ""
            echo -e "${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
            echo -e "${CYAN}  Streaming 프로필 (Kafka + ClickHouse) 설치 여부${NC}"
            echo -e "${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
            echo ""
            echo -e "  ${BLUE}Kafka${NC}: 분산 메시지 스트리밍 플랫폼 (실시간 데이터 처리)"
            echo -e "  ${BLUE}ClickHouse${NC}: 고성능 OLAP 데이터베이스 (분석 쿼리 최적화)"
            echo ""
            echo -e "  ${YELLOW}권장 사양${NC}: RAM 16GB 이상, CPU 8코어 이상"
            echo -e "  ${YELLOW}추가 디스크${NC}: 약 5GB 이상 필요"
            echo ""
            
            if [ $RAM_GB -ge 16 ] && [ $CPU_CORES -ge 8 ]; then
                echo -e "  ${GREEN}✓ 시스템이 권장 사양을 충족합니다.${NC}"
            else
                echo -e "  ${RED}✗ 시스템이 권장 사양에 미달합니다. 설치 시 성능 저하가 발생할 수 있습니다.${NC}"
            fi
            echo ""
            
            read -p "  Streaming 프로필을 설치하시겠습니까? (y/N): " streaming_choice
            case "$streaming_choice" in
                [yY]|[yY][eE][sS])
                    ENABLE_STREAMING_PROFILE="true"
                    echo -e "   ${GREEN}✓ Streaming 프로필이 활성화됩니다.${NC}"
                    ;;
                *)
                    ENABLE_STREAMING_PROFILE="false"
                    echo -e "   ${YELLOW}✗ Streaming 프로필을 건너뜁니다.${NC}"
                    ;;
            esac
            
            echo ""
            echo -e "${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
            echo -e "${CYAN}  ETL 프로필 (Celery Workers) 설치 여부${NC}"
            echo -e "${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
            echo ""
            echo -e "  ${BLUE}Celery${NC}: 분산 태스크 큐 (백그라운드 작업 처리)"
            echo ""
            
            read -p "  ETL 프로필을 설치하시겠습니까? (y/N): " etl_choice
            case "$etl_choice" in
                [yY]|[yY][eE][sS])
                    ENABLE_ETL_PROFILE="true"
                    echo -e "   ${GREEN}✓ ETL 프로필이 활성화됩니다.${NC}"
                    ;;
                *)
                    ENABLE_ETL_PROFILE="false"
                    echo -e "   ${YELLOW}✗ ETL 프로필을 건너뜁니다.${NC}"
                    ;;
            esac
            echo ""
        else
            echo -e "   선택적 프로필: ${YELLOW}비대화형 모드 (기본값 사용)${NC}"
            echo -e "   ${BLUE}팁:${NC} AUTO_STREAMING=1 또는 AUTO_ETL=1 환경 변수로 활성화 가능"
        fi
    fi
    
    if [ "${AUTO_ETL:-0}" = "1" ]; then
        ENABLE_ETL_PROFILE="true"
        echo -e "   ETL 프로필: ${GREEN}자동 활성화${NC}"
    fi
}

# ============================================================================
# 환경 파일 생성
# ============================================================================
generate_env_file() {
    echo ""
    echo -e "${BLUE}═══════════════════════════════════════════════════════════════${NC}"
    echo -e "${GREEN}환경 설정 파일 생성 중...${NC}"
    
    # 명시적 기본값 설정 (비대화형 환경 대비)
    ENABLE_STREAMING_PROFILE="${ENABLE_STREAMING_PROFILE:-false}"
    ENABLE_ETL_PROFILE="${ENABLE_ETL_PROFILE:-false}"
    
    # 항상 프로젝트 루트에 생성
    ENV_FILE="${PROJECT_ROOT}/.env.docker"
    
    cat > "$ENV_FILE" << EOF
# ============================================================================
# AI 빅데이터 분석 플랫폼 - 자동 생성 환경 설정
# 생성 시간: $(date '+%Y-%m-%d %H:%M:%S')
# ============================================================================

# 시스템 정보
SYSTEM_TIER="${SYSTEM_TIER}"
CPU_CORES=${CPU_CORES}
RAM_GB=${RAM_GB}
GPU_TYPE="${GPU_TYPE}"
GPU_NAME="${GPU_NAME}"
NETWORK_MODE="${NETWORK_MODE}"

# ============================================================================
# Ollama AI 설정
# ============================================================================
OLLAMA_IMAGE="${OLLAMA_IMAGE}"
OLLAMA_NUM_THREADS=${OLLAMA_THREADS}
OLLAMA_NUM_PARALLEL=${OLLAMA_CONCURRENT}
OLLAMA_NUM_CTX=${OLLAMA_CONTEXT}
OLLAMA_NUM_BATCH=${OLLAMA_BATCH}
OLLAMA_NUM_GPU=${GPU_LAYERS}
OLLAMA_KEEP_ALIVE="5m"
OLLAMA_MAX_LOADED_MODELS=${OLLAMA_CONCURRENT}

# 권장 모델
OLLAMA_DEFAULT_MODEL="${RECOMMENDED_MODEL}"
OLLAMA_EMBEDDING_MODEL="nomic-embed-text:latest"

# ============================================================================
# PostgreSQL 설정
# ============================================================================
POSTGRES_SHARED_BUFFERS=${POSTGRES_SHARED_BUFFERS}
POSTGRES_WORK_MEM=${POSTGRES_WORK_MEM}
POSTGRES_EFFECTIVE_CACHE_SIZE=$((RAM_GB * 3 / 4))GB
POSTGRES_MAX_CONNECTIONS=100

# ============================================================================
# Node.js 애플리케이션 설정
# ============================================================================
NODE_OPTIONS=--max-old-space-size=${NODE_MAX_MEMORY}
NODE_ENV=production

# ============================================================================
# Python Stats API 설정
# ============================================================================
PYTHON_MEMORY_LIMIT=${PYTHON_MEMORY_LIMIT}
UVICORN_WORKERS=$((CPU_CORES / 2 > 0 ? CPU_CORES / 2 : 1))

# ============================================================================
# Docker 리소스 제한
# ============================================================================
# Ollama 컨테이너
OLLAMA_CPU_LIMIT=$((CPU_CORES * 3 / 4))
OLLAMA_MEMORY_LIMIT=$((RAM_GB * 60 / 100))g

# 앱 컨테이너
APP_CPU_LIMIT=$((CPU_CORES / 4 > 0 ? CPU_CORES / 4 : 1))
APP_MEMORY_LIMIT=$((RAM_GB * 20 / 100 > 0 ? RAM_GB * 20 / 100 : 1))g

# PostgreSQL 컨테이너
POSTGRES_CPU_LIMIT=$((CPU_CORES / 4 > 0 ? CPU_CORES / 4 : 1))
POSTGRES_MEMORY_LIMIT=$((RAM_GB * 15 / 100 > 0 ? RAM_GB * 15 / 100 : 1))g

# ============================================================================
# 프로필 활성화 (옵션)
# ============================================================================
# ETL 프로필 (Celery workers)
ENABLE_ETL_PROFILE=${ENABLE_ETL_PROFILE}

# 스트리밍 프로필 (Kafka + ClickHouse)
ENABLE_STREAMING_PROFILE=${ENABLE_STREAMING_PROFILE}

# ============================================================================
# 오프라인/폐쇄망 설정
# ============================================================================
$(if [ "$NETWORK_MODE" = "offline" ]; then
  echo "# 폐쇄망 환경 감지됨 - 오프라인 모드 활성화"
  echo "TRANSFORMERS_OFFLINE=1"
  echo "HF_HUB_OFFLINE=1"
  echo "AUTO_DOWNLOAD_MODELS=false"
else
  echo "# 온라인 환경"
  echo "TRANSFORMERS_OFFLINE=0"
  echo "HF_HUB_OFFLINE=0"
  echo "AUTO_DOWNLOAD_MODELS=true"
fi)
EOF

    echo -e "   ${GREEN}✓ ${ENV_FILE} 생성 완료${NC}"
}

# ============================================================================
# 요약 출력
# ============================================================================
print_summary() {
    echo ""
    echo -e "${BLUE}╔══════════════════════════════════════════════════════════════╗${NC}"
    echo -e "${BLUE}║                      설정 요약                               ║${NC}"
    echo -e "${BLUE}╚══════════════════════════════════════════════════════════════╝${NC}"
    echo ""
    echo -e "  ${GREEN}시스템 티어:${NC} ${SYSTEM_TIER}"
    echo -e "  ${GREEN}CPU:${NC} ${CPU_CORES} cores (Ollama: ${OLLAMA_THREADS} threads)"
    echo -e "  ${GREEN}RAM:${NC} ${RAM_GB}GB"
    echo -e "  ${GREEN}GPU:${NC} ${GPU_TYPE} - ${GPU_NAME} (${GPU_LAYERS} layers)"
    echo -e "  ${GREEN}권장 모델:${NC} ${RECOMMENDED_MODEL}"
    echo -e "  ${GREEN}네트워크:${NC} ${NETWORK_MODE}"
    echo ""
    echo -e "  ${CYAN}선택적 프로필:${NC}"
    if [ "$ENABLE_STREAMING_PROFILE" = "true" ]; then
        echo -e "    ${GREEN}✓ Streaming (Kafka + ClickHouse)${NC}"
    else
        echo -e "    ${YELLOW}✗ Streaming (Kafka + ClickHouse)${NC}"
    fi
    if [ "$ENABLE_ETL_PROFILE" = "true" ]; then
        echo -e "    ${GREEN}✓ ETL (Celery Workers)${NC}"
    else
        echo -e "    ${YELLOW}✗ ETL (Celery Workers)${NC}"
    fi
    echo ""
    echo -e "${YELLOW}사용 방법:${NC}"
    echo -e "  1. 환경 설정 확인: ${GREEN}cat .env.docker${NC}"
    echo -e "  2. 스마트 빌드:    ${GREEN}./scripts/smart-compose.sh build${NC}"
    echo -e "  3. 서비스 시작:    ${GREEN}./scripts/smart-compose.sh up -d${NC}"
    if [ "$ENABLE_STREAMING_PROFILE" = "true" ] || [ "$ENABLE_ETL_PROFILE" = "true" ]; then
        echo ""
        echo -e "${CYAN}활성화된 프로필 사용:${NC}"
        [ "$ENABLE_STREAMING_PROFILE" = "true" ] && echo -e "  ${GREEN}docker compose --profile streaming up -d${NC}"
        [ "$ENABLE_ETL_PROFILE" = "true" ] && echo -e "  ${GREEN}docker compose --profile etl up -d${NC}"
    fi
    echo ""
    echo -e "${YELLOW}배포 및 오케스트레이션:${NC}"
    echo -e "  자동 설치 (전체):   ${GREEN}./scripts/setup.sh${NC}"
    echo -e "  개발 환경:          ${GREEN}./scripts/deploy.sh dev${NC}"
    echo -e "  롤링 업데이트:      ${GREEN}./scripts/deploy.sh rolling${NC}"
    echo -e "  Swarm 배포:         ${GREEN}./scripts/deploy.sh swarm-deploy${NC}"
    echo -e "  서비스 스케일링:    ${GREEN}./scripts/deploy.sh swarm-scale app 3${NC}"
    echo -e "  롤백:               ${GREEN}./scripts/deploy.sh rollback${NC}"
    echo ""
}

# ============================================================================
# 메인 실행
# ============================================================================
main() {
    detect_cpu
    detect_ram
    detect_gpu
    detect_disk
    detect_network
    select_optional_profiles
    generate_env_file
    print_summary
}

main "$@"
