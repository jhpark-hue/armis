#!/bin/bash
# smart-compose.sh - 시스템 자원 기반 스마트 Docker Compose 실행 스크립트
# 시스템 스펙을 자동으로 체크하고, 최적화된 설정으로 Docker Compose 실행
#
# 사용법:
#   ./scripts/smart-compose.sh build              # 시스템 자원 감지 후 빌드
#   ./scripts/smart-compose.sh up -d              # 최적화된 설정으로 서비스 시작
#   ./scripts/smart-compose.sh up -d --all        # 가능한 모든 프로필 설치
#   ./scripts/smart-compose.sh down               # 모든 서비스 중지
#   ./scripts/smart-compose.sh logs -f            # 로그 확인
#   ./scripts/smart-compose.sh detect             # 시스템 자원 재감지
#   ./scripts/smart-compose.sh status             # 시스템 및 서비스 상태 확인
#
# 환경 변수:
#   FORCE_STREAMING=1  : 스펙 체크 무시하고 streaming 프로필 강제 설치
#   FORCE_ETL=1        : 스펙 체크 무시하고 etl 프로필 강제 설치
#   SKIP_SPEC_CHECK=1  : 스펙 체크 완전히 건너뛰기

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
ENV_FILE="$PROJECT_DIR/.env.docker"

# 색상 정의
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
NC='\033[0m'

# ============================================================================
# 시스템 정보 가져오기
# ============================================================================
get_total_ram_gb() {
  if [[ "$OSTYPE" == "linux-gnu"* ]] || [[ -f /proc/meminfo ]]; then
    awk '/MemTotal/ {printf "%.0f", $2/1024/1024}' /proc/meminfo
  elif [[ "$OSTYPE" == "darwin"* ]]; then
    sysctl -n hw.memsize | awk '{printf "%.0f", $1/1024/1024/1024}'
  else
    echo "32"  # 기본값
  fi
}

get_cpu_cores() {
  if [[ "$OSTYPE" == "linux-gnu"* ]] || [[ -f /proc/cpuinfo ]]; then
    grep -c ^processor /proc/cpuinfo 2>/dev/null || nproc 2>/dev/null || echo "4"
  elif [[ "$OSTYPE" == "darwin"* ]]; then
    sysctl -n hw.ncpu
  else
    echo "4"  # 기본값
  fi
}

is_wsl2() {
  grep -qi "microsoft\|WSL" /proc/version 2>/dev/null || \
  [ -f /proc/sys/fs/binfmt_misc/WSLInterop ]
}

detect_gpu() {
  GPU_TYPE="cpu"
  GPU_NAME="None"
  
  # NVIDIA GPU
  if command -v nvidia-smi &> /dev/null; then
    GPU_INFO=$(nvidia-smi --query-gpu=name --format=csv,noheader 2>/dev/null || echo "")
    if [ -n "$GPU_INFO" ]; then
      GPU_TYPE="nvidia"
      GPU_NAME="$GPU_INFO"
    fi
  fi
  
  # Intel GPU
  if [ "$GPU_TYPE" = "cpu" ] && command -v xpu-smi &> /dev/null; then
    GPU_TYPE="intel"
    GPU_NAME="Intel GPU"
  fi
  
  # AMD GPU
  if [ "$GPU_TYPE" = "cpu" ] && command -v rocm-smi &> /dev/null; then
    GPU_TYPE="amd"
    GPU_NAME="AMD GPU"
  fi
  
  # Apple Silicon
  if [ "$GPU_TYPE" = "cpu" ] && [ "$(uname)" = "Darwin" ]; then
    CHIP=$(sysctl -n machdep.cpu.brand_string 2>/dev/null || echo "")
    if [[ "$CHIP" == *"Apple"* ]]; then
      GPU_TYPE="apple"
      GPU_NAME="Apple Silicon"
    fi
  fi
  
  echo "$GPU_TYPE"
}

# ============================================================================
# 환경 파일 생성/로드
# ============================================================================
ensure_env_file() {
  if [ ! -f "$ENV_FILE" ] || [ "${FORCE_DETECT:-0}" == "1" ]; then
    if [ -f "$SCRIPT_DIR/detect-resources.sh" ]; then
      echo -e "${BLUE}[INFO]${NC} 시스템 자원 감지 및 환경 설정 생성 중..."
      bash "$SCRIPT_DIR/detect-resources.sh"
    else
      echo -e "${YELLOW}[WARN]${NC} detect-resources.sh 없음, 기본 환경 파일 생성 중..."
      generate_default_env
    fi
  fi
}

generate_default_env() {
  # 기본 환경 파일 생성 (detect-resources.sh가 없을 때)
  calculate_docker_resources
  
  cat > "$ENV_FILE" << EOF
# 자동 생성 환경 설정 (기본값)
SYSTEM_TIER=${SYSTEM_TIER}
CPU_CORES=${CPU_CORES}
RAM_GB=${TOTAL_RAM}
GPU_TYPE=${GPU_TYPE}
OLLAMA_NUM_THREADS=${OLLAMA_NUM_THREADS}
OLLAMA_NUM_PARALLEL=${OLLAMA_NUM_PARALLEL}
OLLAMA_NUM_CTX=${OLLAMA_NUM_CTX}
OLLAMA_NUM_BATCH=${OLLAMA_NUM_BATCH}
OLLAMA_NUM_GPU=${OLLAMA_NUM_GPU}
OLLAMA_CPU_LIMIT=${OLLAMA_CPU_LIMIT}
OLLAMA_MEMORY_LIMIT=${OLLAMA_MEMORY_LIMIT}g
APP_CPU_LIMIT=${APP_CPU_LIMIT}
APP_MEMORY_LIMIT=${APP_MEMORY_LIMIT}g
EOF
  echo -e "${GREEN}[OK]${NC} 기본 환경 파일 생성: $ENV_FILE"
}

load_env_vars() {
  if [ -f "$ENV_FILE" ]; then
    source "$ENV_FILE"
    return 0
  fi
  return 1
}

# ============================================================================
# 리소스 기반 설정 계산
# ============================================================================
calculate_docker_resources() {
  TOTAL_RAM=$(get_total_ram_gb)
  CPU_CORES=$(get_cpu_cores)
  GPU_TYPE=$(detect_gpu)
  
  # Ollama 설정
  OLLAMA_THREADS=$((CPU_CORES * 3 / 4))
  [ $OLLAMA_THREADS -lt 2 ] && OLLAMA_THREADS=2
  [ $OLLAMA_THREADS -gt 16 ] && OLLAMA_THREADS=16
  
  OLLAMA_CONCURRENT=$((CPU_CORES / 4))
  [ $OLLAMA_CONCURRENT -lt 1 ] && OLLAMA_CONCURRENT=1
  [ $OLLAMA_CONCURRENT -gt 8 ] && OLLAMA_CONCURRENT=8
  
  # 컨텍스트/배치 크기
  if [ $TOTAL_RAM -ge 64 ]; then
    OLLAMA_CONTEXT=16384
    OLLAMA_BATCH=2048
    SYSTEM_TIER="ultra"
  elif [ $TOTAL_RAM -ge 32 ]; then
    OLLAMA_CONTEXT=8192
    OLLAMA_BATCH=1024
    SYSTEM_TIER="high"
  elif [ $TOTAL_RAM -ge 16 ]; then
    OLLAMA_CONTEXT=4096
    OLLAMA_BATCH=512
    SYSTEM_TIER="medium"
  else
    OLLAMA_CONTEXT=2048
    OLLAMA_BATCH=256
    SYSTEM_TIER="low"
  fi
  
  # GPU 레이어
  case "$GPU_TYPE" in
    nvidia) GPU_LAYERS=32 ;;
    intel)  GPU_LAYERS=24 ;;
    amd)    GPU_LAYERS=24 ;;
    apple)  GPU_LAYERS=99 ;;
    *)      GPU_LAYERS=0 ;;
  esac
  
  # Docker 리소스 제한
  OLLAMA_CPU_LIMIT=$((CPU_CORES * 3 / 4))
  OLLAMA_MEMORY_LIMIT=$((TOTAL_RAM * 60 / 100))
  APP_CPU_LIMIT=$((CPU_CORES / 4))
  [ $APP_CPU_LIMIT -lt 1 ] && APP_CPU_LIMIT=1
  APP_MEMORY_LIMIT=$((TOTAL_RAM * 20 / 100))
  [ $APP_MEMORY_LIMIT -lt 1 ] && APP_MEMORY_LIMIT=1
  
  # 환경 변수 내보내기
  export OLLAMA_NUM_THREADS=$OLLAMA_THREADS
  export OLLAMA_NUM_PARALLEL=$OLLAMA_CONCURRENT
  export OLLAMA_NUM_CTX=$OLLAMA_CONTEXT
  export OLLAMA_NUM_BATCH=$OLLAMA_BATCH
  export OLLAMA_NUM_GPU=$GPU_LAYERS
  export OLLAMA_CPU_LIMIT
  export OLLAMA_MEMORY_LIMIT
  export APP_CPU_LIMIT
  export APP_MEMORY_LIMIT
  export GPU_TYPE
  export SYSTEM_TIER
}

# ============================================================================
# 요구 사양 및 프로필 결정
# ============================================================================
STREAMING_MIN_RAM=16
STREAMING_MIN_CPU=8
ETL_MIN_RAM=8
ETL_MIN_CPU=4

determine_profiles() {
  TOTAL_RAM=$(get_total_ram_gb)
  CPU_CORES=$(get_cpu_cores)
  PROFILES=""
  EXTRA_COMPOSE_FILES=""
  
  # GPU 프로필 (런타임 검증 포함)
  GPU_TYPE=$(detect_gpu)
  GPU_PROFILE="cpu-only"
  
  case "$GPU_TYPE" in
    nvidia)
      # NVIDIA 컨테이너 런타임 검증
      if docker run --rm --gpus all nvidia/cuda:12.0-base nvidia-smi > /dev/null 2>&1; then
        GPU_PROFILE="nvidia-gpu"
        # WSL2 감지 시 오버라이드 파일 자동 적용
        if is_wsl2; then
          WSL2_OVERRIDE_FILE="$PROJECT_DIR/docker-compose.wsl2-nvidia.yml"
          if [ -f "$WSL2_OVERRIDE_FILE" ]; then
            EXTRA_COMPOSE_FILES="-f $WSL2_OVERRIDE_FILE"
            echo -e "${CYAN}[WSL2]${NC} WSL2 환경 감지 → wsl2-nvidia 오버라이드 적용"
          fi
        fi
        echo -e "${GREEN}[OK]${NC} NVIDIA GPU 런타임 확인됨"
      else
        echo -e "${YELLOW}[WARN]${NC} NVIDIA 런타임 미설치, CPU 모드로 폴백"
        # WSL2이면 setup 스크립트 안내
        if is_wsl2; then
          echo -e "${CYAN}[WSL2]${NC} WSL2 환경에서 NVIDIA 오류 발생 시 실행:"
          echo -e "        bash scripts/setup-wsl2-nvidia.sh"
        fi
      fi
      ;;
    intel)
      if [ -d "/dev/dri" ] && [ -r "/dev/dri/renderD128" ]; then
        GPU_PROFILE="intel-gpu"
        echo -e "${GREEN}[OK]${NC} Intel GPU 디바이스 확인됨"
      else
        echo -e "${YELLOW}[WARN]${NC} Intel GPU 디바이스 접근 불가, CPU 모드로 폴백"
      fi
      ;;
    amd)
      if [ -d "/dev/dri" ] && [ -e "/dev/kfd" ]; then
        GPU_PROFILE="amd-gpu"
        echo -e "${GREEN}[OK]${NC} AMD GPU 디바이스 확인됨"
      else
        echo -e "${YELLOW}[WARN]${NC} AMD GPU 디바이스 접근 불가, CPU 모드로 폴백"
      fi
      ;;
    apple)
      GPU_PROFILE="cpu-only"  # Apple Silicon은 기본 Ollama 이미지 사용
      echo -e "${GREEN}[OK]${NC} Apple Silicon Metal 가속 사용"
      ;;
  esac
  
  PROFILES="$PROFILES --profile $GPU_PROFILE"

  # 스펙 체크 건너뛰기
  if [ "${SKIP_SPEC_CHECK:-0}" == "1" ]; then
    echo -e "${YELLOW}[WARN]${NC} 스펙 체크 건너뜀 (SKIP_SPEC_CHECK=1)"
    return
  fi

  # .env.docker에서 프로필 설정 로드
  load_env_vars 2>/dev/null || true
  
  # ETL 프로필 체크 (환경 설정 우선)
  if [ "${FORCE_ETL:-0}" == "1" ]; then
    echo -e "${YELLOW}[WARN]${NC} ETL 프로필 강제 활성화 (FORCE_ETL=1)"
    PROFILES="$PROFILES --profile etl"
  elif [ "${ENABLE_ETL_PROFILE:-false}" == "true" ]; then
    echo -e "${GREEN}[OK]${NC} ETL 프로필 활성화 (환경 설정: ENABLE_ETL_PROFILE=true)"
    PROFILES="$PROFILES --profile etl"
  else
    echo -e "${YELLOW}[SKIP]${NC} ETL 프로필 건너뜀 (ENABLE_ETL_PROFILE=false)"
  fi

  # Streaming 프로필 체크 (환경 설정 우선)
  if [ "${FORCE_STREAMING:-0}" == "1" ]; then
    echo -e "${YELLOW}[WARN]${NC} Streaming 프로필 강제 활성화 (FORCE_STREAMING=1)"
    PROFILES="$PROFILES --profile streaming"
  elif [ "${ENABLE_STREAMING_PROFILE:-false}" == "true" ]; then
    echo -e "${GREEN}[OK]${NC} Streaming 프로필 활성화 (환경 설정: ENABLE_STREAMING_PROFILE=true)"
    PROFILES="$PROFILES --profile streaming"
  else
    echo -e "${YELLOW}[SKIP]${NC} Streaming 프로필 건너뜀 (ENABLE_STREAMING_PROFILE=false)"
  fi
}

# ============================================================================
# 상태 출력
# ============================================================================
print_status() {
  TOTAL_RAM=$(get_total_ram_gb)
  CPU_CORES=$(get_cpu_cores)
  GPU_TYPE=$(detect_gpu)
  
  echo ""
  echo -e "${BLUE}╔══════════════════════════════════════════════════════════════╗${NC}"
  echo -e "${BLUE}║              시스템 자원 및 Docker 설정 상태                  ║${NC}"
  echo -e "${BLUE}╚══════════════════════════════════════════════════════════════╝${NC}"
  echo ""
  echo -e "${CYAN}[시스템 정보]${NC}"
  echo -e "  CPU: ${GREEN}${CPU_CORES} cores${NC}"
  echo -e "  RAM: ${GREEN}${TOTAL_RAM}GB${NC}"
  echo -e "  GPU: ${GREEN}${GPU_TYPE}${NC}"
  
  if load_env_vars; then
    echo ""
    echo -e "${CYAN}[최적화 설정 (.env.docker)]${NC}"
    echo -e "  시스템 티어: ${GREEN}${SYSTEM_TIER:-unknown}${NC}"
    echo -e "  Ollama 스레드: ${GREEN}${OLLAMA_NUM_THREADS:-auto}${NC}"
    echo -e "  Ollama 동시 추론: ${GREEN}${OLLAMA_NUM_PARALLEL:-auto}${NC}"
    echo -e "  Ollama 컨텍스트: ${GREEN}${OLLAMA_NUM_CTX:-auto}${NC}"
    echo -e "  GPU 레이어: ${GREEN}${OLLAMA_NUM_GPU:-0}${NC}"
  else
    echo ""
    echo -e "${YELLOW}[INFO]${NC} 환경 설정 파일이 없습니다. 'detect' 명령으로 생성하세요."
  fi
  
  echo ""
  echo -e "${CYAN}[Docker 서비스 상태]${NC}"
  docker compose ps 2>/dev/null || echo "  서비스가 실행 중이지 않거나 docker-compose.yml이 없습니다."
  echo ""
}

# ============================================================================
# 메인 실행
# ============================================================================
cd "$PROJECT_DIR"

case "${1:-}" in
  detect)
    echo -e "${BLUE}[INFO]${NC} 시스템 자원 재감지 중..."
    if [ -f "$SCRIPT_DIR/detect-resources.sh" ]; then
      FORCE_DETECT=1 bash "$SCRIPT_DIR/detect-resources.sh"
    else
      calculate_docker_resources
      echo -e "${GREEN}[OK]${NC} CPU: ${CPU_CORES} cores, RAM: ${TOTAL_RAM}GB, GPU: ${GPU_TYPE}, Tier: ${SYSTEM_TIER}"
    fi
    exit 0
    ;;
    
  status)
    print_status
    exit 0
    ;;
    
  build|up|pull)
    ensure_env_file
    calculate_docker_resources
    determine_profiles
    
    echo ""
    echo -e "${BLUE}[시스템]${NC} RAM ${TOTAL_RAM}GB, CPU ${CPU_CORES} cores, GPU ${GPU_TYPE}, Tier ${SYSTEM_TIER}"
    echo -e "${BLUE}[Ollama]${NC} Threads ${OLLAMA_NUM_THREADS}, Parallel ${OLLAMA_NUM_PARALLEL}, Context ${OLLAMA_NUM_CTX}, GPU Layers ${OLLAMA_NUM_GPU}"
    echo ""
    
    # --all 옵션 처리
    if [[ " $* " =~ " --all " ]]; then
      echo -e "${BLUE}[INFO]${NC} 모든 가능한 프로필 활성화"
      ARGS=$(echo "${@:2}" | sed 's/--all//')
    else
      ARGS="${@:2}"
    fi
    
    # 환경 파일 로드 (export로 환경 변수 설정)
    if [ -f "$ENV_FILE" ]; then
      echo -e "${BLUE}[INFO]${NC} 환경 파일 로드: $ENV_FILE"
      set -a  # 자동 export 활성화
      source "$ENV_FILE"
      set +a  # 자동 export 비활성화
    fi
    
    # Docker Compose 명령어 결정 (V1 vs V2)
    if docker compose version > /dev/null 2>&1; then
      DOCKER_COMPOSE="docker compose"
    elif command -v docker-compose > /dev/null 2>&1; then
      DOCKER_COMPOSE="docker-compose"
    else
      echo -e "${RED}[ERROR]${NC} Docker Compose가 설치되지 않았습니다."
      exit 1
    fi
    
    echo -e "${BLUE}[실행]${NC} $DOCKER_COMPOSE $EXTRA_COMPOSE_FILES $PROFILES $1 $ARGS"
    echo ""
    
    exec $DOCKER_COMPOSE $EXTRA_COMPOSE_FILES $PROFILES "$1" $ARGS
    ;;
    
  down|restart|logs|ps|exec)
    ARGS="${@:2}"
    # Docker Compose 명령어 결정 (V1 vs V2)
    if docker compose version > /dev/null 2>&1; then
      DOCKER_COMPOSE="docker compose"
    elif command -v docker-compose > /dev/null 2>&1; then
      DOCKER_COMPOSE="docker-compose"
    else
      echo -e "${RED}[ERROR]${NC} Docker Compose가 설치되지 않았습니다."
      exit 1
    fi
    exec $DOCKER_COMPOSE "$1" $ARGS
    ;;
    
  help|--help|-h)
    echo ""
    echo -e "${BLUE}smart-compose.sh - 시스템 자원 기반 스마트 Docker Compose${NC}"
    echo ""
    echo -e "${GREEN}사용법:${NC}"
    echo "  ./scripts/smart-compose.sh <command> [options]"
    echo ""
    echo -e "${GREEN}명령어:${NC}"
    echo "  build     시스템 자원에 최적화된 빌드 실행"
    echo "  up        서비스 시작 (예: up -d)"
    echo "  down      서비스 중지"
    echo "  restart   서비스 재시작"
    echo "  logs      로그 확인 (예: logs -f ollama)"
    echo "  ps        서비스 상태 확인"
    echo "  pull      이미지 업데이트"
    echo "  detect    시스템 자원 재감지 및 설정 갱신"
    echo "  status    시스템 및 서비스 전체 상태 확인"
    echo ""
    echo -e "${GREEN}환경 변수:${NC}"
    echo "  FORCE_ETL=1       ETL 프로필 강제 활성화"
    echo "  FORCE_STREAMING=1 Streaming 프로필 강제 활성화"
    echo "  SKIP_SPEC_CHECK=1 스펙 체크 건너뛰기"
    echo ""
    exit 0
    ;;
    
  *)
    if [ -n "${1:-}" ]; then
      echo -e "${YELLOW}[WARN]${NC} 알 수 없는 명령: $1"
    fi
    echo "사용법: ./scripts/smart-compose.sh <command> [options]"
    echo "도움말: ./scripts/smart-compose.sh help"
    exit 1
    ;;
esac
