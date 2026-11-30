#!/bin/bash
# setup.sh - AI Big Data Analysis Platform 자동 설치 및 구성 스크립트
# 시스템 자원을 감지하여 최적의 환경 설정을 자동으로 생성합니다.
# CPU/GPU 환경을 자동 판단하여 프로필을 선택하고 언어 모델을 함께 설치합니다.
#
# 사용법:
#   ./scripts/setup.sh              # 전체 설치 (자원 감지 + 환경 설정 + 배포 + 모델 다운로드)
#   ./scripts/setup.sh --env-only   # .env 파일만 생성
#   ./scripts/setup.sh --swarm      # Swarm 모드로 바로 설치
#   ./scripts/setup.sh --dev        # 개발 환경으로 설치
#   ./scripts/setup.sh --info       # 시스템 정보만 출력
#   ./scripts/setup.sh --no-models  # 모델 다운로드 건너뜀
#   ./scripts/setup.sh --offline    # 폐쇄망 모드 (오프라인 설치)

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
cd "$PROJECT_ROOT"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
MAGENTA='\033[0;35m'
BOLD='\033[1m'
DIM='\033[2m'
NC='\033[0m'

ENV_FILE="${PROJECT_ROOT}/.env"
SETUP_LOG="${PROJECT_ROOT}/logs/setup.log"
mkdir -p "$(dirname "$SETUP_LOG")"

SKIP_MODELS=false
OFFLINE_MODE=false

log() {
    local msg="[$(date '+%Y-%m-%d %H:%M:%S')] $1"
    echo -e "$msg"
    echo "$msg" >> "$SETUP_LOG" 2>/dev/null || true
}

# ============================================================================
# 사전 요구사항 확인
# ============================================================================
preflight_checks() {
    echo -e "${CYAN}[Pre-flight Checks]${NC}"
    local errors=0

    if ! command -v docker &> /dev/null; then
        echo -e "  ${RED}[FAIL]${NC} Docker not found"
        echo -e "  ${DIM}Install: https://docs.docker.com/engine/install/${NC}"
        errors=$((errors + 1))
    else
        local docker_version
        docker_version=$(docker version --format '{{.Server.Version}}' 2>/dev/null || echo "unknown")
        echo -e "  ${GREEN}[OK]${NC} Docker ${docker_version}"
    fi

    if docker compose version > /dev/null 2>&1; then
        local compose_version
        compose_version=$(docker compose version --short 2>/dev/null || echo "unknown")
        echo -e "  ${GREEN}[OK]${NC} Docker Compose ${compose_version}"
    elif command -v docker-compose > /dev/null 2>&1; then
        echo -e "  ${GREEN}[OK]${NC} docker-compose (legacy)"
    else
        echo -e "  ${RED}[FAIL]${NC} Docker Compose not found"
        errors=$((errors + 1))
    fi

    if command -v curl &> /dev/null; then
        echo -e "  ${GREEN}[OK]${NC} curl"
    else
        echo -e "  ${RED}[FAIL]${NC} curl not found (required for model download)"
        errors=$((errors + 1))
    fi

    local min_disk_gb=20
    local avail_gb
    avail_gb=$(df -BG "$PROJECT_ROOT" 2>/dev/null | tail -1 | awk '{gsub(/G/,"",$4); print $4}' || echo 0)
    if [ "$avail_gb" -lt "$min_disk_gb" ] 2>/dev/null; then
        echo -e "  ${YELLOW}[WARN]${NC} Disk: ${avail_gb}GB available (recommended: ${min_disk_gb}GB+)"
    else
        echo -e "  ${GREEN}[OK]${NC} Disk: ${avail_gb}GB available"
    fi

    for port in ${APP_PORT:-37700} ${PGPORT:-35432} ${REDIS_PORT:-36379} ${OLLAMA_PORT:-11440}; do
        if ss -tuln 2>/dev/null | grep -q ":${port} " || netstat -tuln 2>/dev/null | grep -q ":${port} "; then
            echo -e "  ${YELLOW}[WARN]${NC} Port ${port} already in use"
        fi
    done

    echo ""

    if [ $errors -gt 0 ]; then
        echo -e "${RED}${BOLD}Pre-flight checks failed. Please fix the above issues.${NC}"
        exit 1
    fi
}

# ============================================================================
# CPU 감지 (향상)
# ============================================================================
detect_cpu() {
    if [ -f /proc/cpuinfo ]; then
        CPU_CORES=$(grep -c ^processor /proc/cpuinfo 2>/dev/null || echo 4)
        CPU_MODEL=$(grep "model name" /proc/cpuinfo | head -1 | cut -d: -f2 | xargs 2>/dev/null || echo "Unknown")
        CPU_ARCH=$(uname -m 2>/dev/null || echo "unknown")

        CPU_HAS_AVX=$(grep -q "avx" /proc/cpuinfo 2>/dev/null && echo "true" || echo "false")
        CPU_HAS_AVX2=$(grep -q "avx2" /proc/cpuinfo 2>/dev/null && echo "true" || echo "false")
        CPU_HAS_AVX512=$(grep -q "avx512" /proc/cpuinfo 2>/dev/null && echo "true" || echo "false")
        CPU_HAS_FMA=$(grep -q "fma" /proc/cpuinfo 2>/dev/null && echo "true" || echo "false")

        if echo "$CPU_MODEL" | grep -qi "intel"; then
            CPU_VENDOR="Intel"
        elif echo "$CPU_MODEL" | grep -qi "amd"; then
            CPU_VENDOR="AMD"
        elif echo "$CPU_MODEL" | grep -qi "arm\|apple\|graviton"; then
            CPU_VENDOR="ARM"
        else
            CPU_VENDOR="Unknown"
        fi
    elif command -v sysctl &> /dev/null; then
        CPU_CORES=$(sysctl -n hw.ncpu 2>/dev/null || echo 4)
        CPU_MODEL=$(sysctl -n machdep.cpu.brand_string 2>/dev/null || echo "Unknown")
        CPU_ARCH=$(uname -m 2>/dev/null || echo "unknown")
        CPU_HAS_AVX="false"; CPU_HAS_AVX2="false"; CPU_HAS_AVX512="false"; CPU_HAS_FMA="false"
        CPU_VENDOR="Unknown"
    else
        CPU_CORES=4; CPU_MODEL="Unknown"; CPU_ARCH="unknown"
        CPU_HAS_AVX="false"; CPU_HAS_AVX2="false"; CPU_HAS_AVX512="false"; CPU_HAS_FMA="false"
        CPU_VENDOR="Unknown"
    fi

    if [ "$CPU_HAS_AVX512" = "true" ]; then
        CPU_SIMD_LEVEL="AVX-512"
    elif [ "$CPU_HAS_AVX2" = "true" ]; then
        CPU_SIMD_LEVEL="AVX2"
    elif [ "$CPU_HAS_AVX" = "true" ]; then
        CPU_SIMD_LEVEL="AVX"
    else
        CPU_SIMD_LEVEL="None"
    fi
}

# ============================================================================
# RAM 감지
# ============================================================================
detect_ram() {
    if [ -f /proc/meminfo ]; then
        RAM_KB=$(grep MemTotal /proc/meminfo | awk '{print $2}')
        RAM_GB=$((RAM_KB / 1024 / 1024))
        RAM_MB=$((RAM_KB / 1024))
        SWAP_KB=$(grep SwapTotal /proc/meminfo 2>/dev/null | awk '{print $2}' || echo 0)
        SWAP_GB=$((SWAP_KB / 1024 / 1024))
    elif command -v sysctl &> /dev/null; then
        RAM_BYTES=$(sysctl -n hw.memsize 2>/dev/null || echo 0)
        RAM_GB=$((RAM_BYTES / 1024 / 1024 / 1024))
        RAM_MB=$((RAM_BYTES / 1024 / 1024))
        SWAP_GB=0
    else
        RAM_GB=8; RAM_MB=8192; SWAP_GB=0
    fi
}

# ============================================================================
# GPU 감지 (향상 — 상세 기능 분석)
# ============================================================================
detect_gpu() {
    GPU_TYPE="none"
    GPU_NAME="None"
    GPU_MEMORY_MB=0
    GPU_COUNT=0
    GPU_DRIVER=""
    GPU_COMPUTE_CAP=""
    GPU_PROFILE="cpu-only"
    GPU_DETAILS=""

    if command -v nvidia-smi &> /dev/null; then
        GPU_TYPE="nvidia"
        GPU_NAME=$(nvidia-smi --query-gpu=name --format=csv,noheader 2>/dev/null | head -1 || echo "NVIDIA GPU")
        GPU_MEMORY_MB=$(nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits 2>/dev/null | head -1 || echo 0)
        GPU_COUNT=$(nvidia-smi --list-gpus 2>/dev/null | wc -l || echo 1)
        GPU_DRIVER=$(nvidia-smi --query-gpu=driver_version --format=csv,noheader 2>/dev/null | head -1 || echo "unknown")
        GPU_COMPUTE_CAP=$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader 2>/dev/null | head -1 || echo "unknown")
        GPU_PROFILE="nvidia-gpu"

        local cuda_ver
        cuda_ver=$(nvidia-smi 2>/dev/null | grep -oP 'CUDA Version: \K[0-9.]+' || echo "unknown")
        GPU_DETAILS="Driver: ${GPU_DRIVER}, CUDA: ${cuda_ver}, Compute: ${GPU_COMPUTE_CAP}"

        if command -v nvidia-smi &> /dev/null; then
            local nvlink_status
            nvlink_status=$(nvidia-smi nvlink --status 2>/dev/null | grep -c "active" || echo 0)
            if [ "$nvlink_status" -gt 0 ]; then
                GPU_DETAILS="${GPU_DETAILS}, NVLink: active (${nvlink_status} links)"
            fi
        fi

    elif [ -d /dev/dri ]; then
        local intel_gpu_found=false
        local amd_gpu_found=false

        if lspci 2>/dev/null | grep -qi "intel.*graphics\|intel.*vga\|intel.*display"; then
            intel_gpu_found=true
        fi
        if lspci 2>/dev/null | grep -qi "amd.*vga\|amd.*display\|radeon\|navi\|vega"; then
            amd_gpu_found=true
        fi

        if [ "$amd_gpu_found" = "true" ] && command -v rocm-smi &> /dev/null; then
            GPU_TYPE="amd"
            GPU_NAME=$(rocm-smi --showproductname 2>/dev/null | grep "Card" | head -1 || echo "AMD GPU")
            GPU_MEMORY_MB=$(rocm-smi --showmeminfo vram 2>/dev/null | grep "Total" | awk '{print $3}' || echo 0)
            GPU_COUNT=$(rocm-smi --list 2>/dev/null | grep -c "GPU" || echo 1)
            GPU_DRIVER=$(modinfo amdgpu 2>/dev/null | grep "^version:" | awk '{print $2}' || echo "unknown")
            GPU_PROFILE="amd-gpu"
            GPU_DETAILS="Driver: ${GPU_DRIVER}, ROCm: $(rocm-smi --showversion 2>/dev/null | head -1 || echo 'unknown')"
        elif [ "$intel_gpu_found" = "true" ]; then
            GPU_TYPE="intel"
            GPU_NAME=$(lspci 2>/dev/null | grep -i "vga\|display\|3d" | grep -i intel | head -1 | sed 's/.*: //' || echo "Intel GPU")
            GPU_COUNT=1
            GPU_PROFILE="intel-gpu"

            local intel_gen=""
            if echo "$GPU_NAME" | grep -qiE "Arc|A[0-9]{3}"; then
                intel_gen="Arc (Xe-HPG)"
                GPU_MEMORY_MB=$(cat /sys/class/drm/card0/device/mem_info_vram_total 2>/dev/null | awk '{print $1/1024/1024}' || echo 0)
            elif echo "$GPU_NAME" | grep -qiE "Flex|Max|Ponte"; then
                intel_gen="Data Center GPU"
                GPU_MEMORY_MB=$(cat /sys/class/drm/card0/device/mem_info_vram_total 2>/dev/null | awk '{print $1/1024/1024}' || echo 0)
            else
                intel_gen="Integrated"
                GPU_MEMORY_MB=0
            fi
            GPU_DRIVER=$(modinfo i915 2>/dev/null | grep "^version:" | awk '{print $2}' || echo "kernel-bundled")
            GPU_DETAILS="Gen: ${intel_gen}, Driver: ${GPU_DRIVER}"

            if [ "$GPU_MEMORY_MB" = "0" ] && [ "$intel_gen" = "Integrated" ]; then
                GPU_DETAILS="${GPU_DETAILS} (shared memory, limited for LLM)"
            fi
        fi
    fi

    if [ "$GPU_TYPE" = "none" ] && command -v rocm-smi &> /dev/null; then
        GPU_TYPE="amd"
        GPU_NAME=$(rocm-smi --showproductname 2>/dev/null | grep "Card" | head -1 || echo "AMD GPU")
        GPU_MEMORY_MB=$(rocm-smi --showmeminfo vram 2>/dev/null | grep "Total" | awk '{print $3}' || echo 0)
        GPU_COUNT=$(rocm-smi --list 2>/dev/null | grep -c "GPU" || echo 1)
        GPU_PROFILE="amd-gpu"
        GPU_DETAILS="ROCm detected"
    fi

    GPU_MEMORY_GB=$((GPU_MEMORY_MB / 1024))

    # T600 (4GB VRAM) 부분 GPU 오프로딩 감지
    GPU_T600_OPTIMIZED=false
    if [ "$GPU_TYPE" = "nvidia" ] && [ "$GPU_MEMORY_MB" -ge 3840 ] 2>/dev/null && [ "$GPU_MEMORY_MB" -lt 5120 ] 2>/dev/null; then
        GPU_T600_OPTIMIZED=true
    fi

    # nvidia-container-toolkit 확인 (Docker GPU 접근 필수)
    NVIDIA_CTK_OK=false
    if [ "$GPU_TYPE" = "nvidia" ]; then
        if rpm -q nvidia-container-toolkit &>/dev/null || \
           dpkg -l 2>/dev/null | grep -q "nvidia-container-toolkit" || \
           [ -f /usr/bin/nvidia-container-runtime ]; then
            NVIDIA_CTK_OK=true
        fi
    fi
}

# ============================================================================
# 디스크 감지
# ============================================================================
detect_disk() {
    DISK_TOTAL_GB=$(df -BG "$PROJECT_ROOT" 2>/dev/null | tail -1 | awk '{gsub(/G/,"",$2); print $2}' || echo 100)
    DISK_AVAIL_GB=$(df -BG "$PROJECT_ROOT" 2>/dev/null | tail -1 | awk '{gsub(/G/,"",$4); print $4}' || echo 50)
}

# ============================================================================
# 네트워크 노드 감지 (Swarm 가능 여부)
# ============================================================================
detect_network() {
    HOSTNAME_IP=$(hostname -I 2>/dev/null | awk '{print $1}' || echo "127.0.0.1")
    SWARM_ACTIVE="false"
    SWARM_NODES=1

    if docker info 2>/dev/null | grep -q "Swarm: active"; then
        SWARM_ACTIVE="true"
        SWARM_NODES=$(docker node ls 2>/dev/null | grep -c "Ready" || echo 1)
    fi
}

# ============================================================================
# 시스템 티어 결정 (GPU 고려)
# ============================================================================
determine_tier() {
    if [ $RAM_GB -ge 128 ] && [ $CPU_CORES -ge 32 ]; then
        SYSTEM_TIER="enterprise"
    elif [ $RAM_GB -ge 64 ] && [ $CPU_CORES -ge 16 ]; then
        SYSTEM_TIER="ultra"
    elif [ $RAM_GB -ge 32 ] && [ $CPU_CORES -ge 8 ]; then
        SYSTEM_TIER="high"
    elif [ $RAM_GB -ge 16 ] && [ $CPU_CORES -ge 4 ]; then
        SYSTEM_TIER="medium"
    else
        SYSTEM_TIER="low"
    fi

    if [ "$GPU_TYPE" != "none" ] && [ "$GPU_MEMORY_MB" -gt 0 ] 2>/dev/null; then
        if [ "$GPU_MEMORY_MB" -ge 40960 ]; then
            [ "$SYSTEM_TIER" = "high" ] && SYSTEM_TIER="ultra"
            [ "$SYSTEM_TIER" = "medium" ] && SYSTEM_TIER="high"
        elif [ "$GPU_MEMORY_MB" -ge 16384 ]; then
            [ "$SYSTEM_TIER" = "medium" ] && SYSTEM_TIER="high"
        fi
    fi
}

# ============================================================================
# 최적 모델 목록 결정 (RAM + GPU VRAM 기반)
# ============================================================================
determine_model_plan() {
    MODELS_ESSENTIAL=()
    MODELS_OPTIONAL=()
    MODEL_PLAN_DESC=""
    ESTIMATED_DOWNLOAD_GB=0

    local total_inference_mem_gb=$RAM_GB
    # T600 4GB VRAM: GPU 메모리는 부분 오프로딩이므로 full 합산하지 않음
    # (모델이 RAM+VRAM 혼용으로 실행되므로 RAM 기반으로 판단)
    if [ "$GPU_MEMORY_MB" -gt 5120 ] 2>/dev/null; then
        total_inference_mem_gb=$((total_inference_mem_gb + GPU_MEMORY_GB))
    fi

    MODELS_ESSENTIAL+=("nomic-embed-text:latest")
    ESTIMATED_DOWNLOAD_GB=$((ESTIMATED_DOWNLOAD_GB + 1))

    # T600 + RAM >= 32GB: 14B 부분 GPU 오프로딩 (16레이어 GPU + 나머지 CPU RAM)
    if [ "$GPU_T600_OPTIMIZED" = "true" ] && [ $RAM_GB -ge 32 ] 2>/dev/null; then
        MODEL_PLAN_DESC="T600-Optimized (14B partial GPU + 7B + 3B)"
        MODELS_ESSENTIAL+=("phi4:14b" "qwen2.5:7b-instruct" "qwen2.5:3b-instruct")
        MODELS_OPTIONAL+=("deepseek-r1:8b" "mistral:7b")
        ESTIMATED_DOWNLOAD_GB=$((ESTIMATED_DOWNLOAD_GB + 16))
        return
    elif [ "$GPU_T600_OPTIMIZED" = "true" ] && [ $RAM_GB -ge 16 ] 2>/dev/null; then
        MODEL_PLAN_DESC="T600-Light (7B partial GPU + 3B)"
        MODELS_ESSENTIAL+=("qwen2.5:7b-instruct" "qwen2.5:3b-instruct")
        MODELS_OPTIONAL+=("phi4:14b")
        ESTIMATED_DOWNLOAD_GB=$((ESTIMATED_DOWNLOAD_GB + 6))
        return
    fi

    if [ $total_inference_mem_gb -ge 80 ]; then
        MODEL_PLAN_DESC="Full (32B + 14B + 7B + 3B)"
        MODELS_ESSENTIAL+=("qwen2.5:32b-instruct" "phi4:14b" "qwen2.5:7b-instruct" "qwen2.5:3b-instruct")
        MODELS_OPTIONAL+=("llama3.3:70b-q4_0" "deepseek-r1:8b" "mistral:7b")
        ESTIMATED_DOWNLOAD_GB=$((ESTIMATED_DOWNLOAD_GB + 36))
    elif [ $total_inference_mem_gb -ge 48 ]; then
        MODEL_PLAN_DESC="High (32B + 7B + 3B)"
        MODELS_ESSENTIAL+=("qwen2.5:32b-instruct" "qwen2.5:7b-instruct" "qwen2.5:3b-instruct")
        MODELS_OPTIONAL+=("phi4:14b" "deepseek-r1:8b")
        ESTIMATED_DOWNLOAD_GB=$((ESTIMATED_DOWNLOAD_GB + 25))
    elif [ $total_inference_mem_gb -ge 32 ]; then
        MODEL_PLAN_DESC="Standard (14B + 7B + 3B)"
        MODELS_ESSENTIAL+=("phi4:14b" "qwen2.5:7b-instruct" "qwen2.5:3b-instruct")
        MODELS_OPTIONAL+=("deepseek-r1:8b" "mistral:7b")
        ESTIMATED_DOWNLOAD_GB=$((ESTIMATED_DOWNLOAD_GB + 16))
    elif [ $total_inference_mem_gb -ge 16 ]; then
        MODEL_PLAN_DESC="Light (7B + 3B)"
        MODELS_ESSENTIAL+=("qwen2.5:7b-instruct" "qwen2.5:3b-instruct")
        MODELS_OPTIONAL+=("mistral:7b")
        ESTIMATED_DOWNLOAD_GB=$((ESTIMATED_DOWNLOAD_GB + 6))
    else
        MODEL_PLAN_DESC="Minimal (3B only)"
        MODELS_ESSENTIAL+=("qwen2.5:3b-instruct")
        ESTIMATED_DOWNLOAD_GB=$((ESTIMATED_DOWNLOAD_GB + 2))
    fi

    if [ "$DISK_AVAIL_GB" -lt "$ESTIMATED_DOWNLOAD_GB" ] 2>/dev/null; then
        echo -e "  ${YELLOW}[WARN]${NC} Disk space may be insufficient for models"
        echo -e "  ${DIM}Need: ~${ESTIMATED_DOWNLOAD_GB}GB, Available: ${DISK_AVAIL_GB}GB${NC}"
    fi

    RECOMMENDED_MODELS=$(IFS=", "; echo "${MODELS_ESSENTIAL[*]}")
}

# ============================================================================
# 티어별 최적 설정 계산
# ============================================================================
calculate_settings() {
    OLLAMA_THREADS=$((CPU_CORES * 3 / 4))
    [ $OLLAMA_THREADS -lt 2 ] && OLLAMA_THREADS=2
    [ $OLLAMA_THREADS -gt 24 ] && OLLAMA_THREADS=24

    OLLAMA_PARALLEL=$((CPU_CORES / 4))
    [ $OLLAMA_PARALLEL -lt 1 ] && OLLAMA_PARALLEL=1
    [ $OLLAMA_PARALLEL -gt 16 ] && OLLAMA_PARALLEL=16

    case "$SYSTEM_TIER" in
        enterprise)
            OLLAMA_CTX=32768
            OLLAMA_BATCH=4096
            OLLAMA_MAX_MODELS=4
            OLLAMA_CPU_LIMIT=$((CPU_CORES / 2))
            OLLAMA_MEM="64G"
            PG_CPU_LIMIT=4
            PG_MEM="8G"
            PG_SHARED_BUFFERS="8GB"
            REDIS_MEM="4G"
            REDIS_MAXMEM="4gb"
            APP_CPU_LIMIT=8
            APP_MEM="16G"
            APP_REPLICAS=3
            PYTHON_CPU_LIMIT=4
            PYTHON_MEM="8G"
            PYTHON_REPLICAS=2
            PYTHON_WORKERS=8
            NODE_MAX_MEM=8192
            ;;
        ultra)
            OLLAMA_CTX=16384
            OLLAMA_BATCH=2048
            OLLAMA_MAX_MODELS=3
            OLLAMA_CPU_LIMIT=$((CPU_CORES / 2))
            OLLAMA_MEM="32G"
            PG_CPU_LIMIT=2
            PG_MEM="6G"
            PG_SHARED_BUFFERS="4GB"
            REDIS_MEM="2G"
            REDIS_MAXMEM="2gb"
            APP_CPU_LIMIT=4
            APP_MEM="8G"
            APP_REPLICAS=2
            PYTHON_CPU_LIMIT=4
            PYTHON_MEM="8G"
            PYTHON_REPLICAS=2
            PYTHON_WORKERS=6
            NODE_MAX_MEM=4096
            ;;
        high)
            OLLAMA_CTX=8192
            OLLAMA_BATCH=1024
            OLLAMA_MAX_MODELS=2
            OLLAMA_CPU_LIMIT=$((CPU_CORES * 2 / 3))
            OLLAMA_MEM="16G"
            PG_CPU_LIMIT=2
            PG_MEM="4G"
            PG_SHARED_BUFFERS="2GB"
            REDIS_MEM="1G"
            REDIS_MAXMEM="1gb"
            APP_CPU_LIMIT=4
            APP_MEM="4G"
            APP_REPLICAS=2
            PYTHON_CPU_LIMIT=2
            PYTHON_MEM="4G"
            PYTHON_REPLICAS=1
            PYTHON_WORKERS=4
            NODE_MAX_MEM=2048
            ;;
        medium)
            OLLAMA_CTX=4096
            OLLAMA_BATCH=512
            OLLAMA_MAX_MODELS=2
            OLLAMA_CPU_LIMIT=$((CPU_CORES * 2 / 3))
            OLLAMA_MEM="8G"
            PG_CPU_LIMIT=1
            PG_MEM="2G"
            PG_SHARED_BUFFERS="1GB"
            REDIS_MEM="512M"
            REDIS_MAXMEM="512mb"
            APP_CPU_LIMIT=2
            APP_MEM="2G"
            APP_REPLICAS=1
            PYTHON_CPU_LIMIT=2
            PYTHON_MEM="2G"
            PYTHON_REPLICAS=1
            PYTHON_WORKERS=2
            NODE_MAX_MEM=1024
            ;;
        low)
            OLLAMA_CTX=2048
            OLLAMA_BATCH=256
            OLLAMA_MAX_MODELS=1
            OLLAMA_CPU_LIMIT=$((CPU_CORES > 2 ? CPU_CORES - 1 : 2))
            OLLAMA_MEM="4G"
            PG_CPU_LIMIT=1
            PG_MEM="1G"
            PG_SHARED_BUFFERS="512MB"
            REDIS_MEM="256M"
            REDIS_MAXMEM="256mb"
            APP_CPU_LIMIT=1
            APP_MEM="1G"
            APP_REPLICAS=1
            PYTHON_CPU_LIMIT=1
            PYTHON_MEM="1G"
            PYTHON_REPLICAS=1
            PYTHON_WORKERS=1
            NODE_MAX_MEM=512
            ;;
    esac

    case "$GPU_TYPE" in
        nvidia) OLLAMA_IMAGE="ollama/ollama:latest" ;;
        intel)  OLLAMA_IMAGE="intelanalytics/ipex-llm-inference-cpp-xpu:latest" ;;
        amd)    OLLAMA_IMAGE="ollama/ollama:rocm" ;;
        *)      OLLAMA_IMAGE="ollama/ollama:0.5.4" ;;
    esac

    # GPU 레이어 계산 (T600 4GB VRAM 부분 오프로딩 포함)
    if [ "$GPU_TYPE" != "none" ] && [ "$GPU_MEMORY_MB" -gt 16384 ] 2>/dev/null; then
        OLLAMA_GPU_LAYERS=999
    elif [ "$GPU_TYPE" != "none" ] && [ "$GPU_MEMORY_MB" -gt 8192 ] 2>/dev/null; then
        OLLAMA_GPU_LAYERS=40
    elif [ "$GPU_TYPE" != "none" ] && [ "$GPU_MEMORY_MB" -gt 5120 ] 2>/dev/null; then
        OLLAMA_GPU_LAYERS=20
    elif [ "$GPU_TYPE" != "none" ] && [ "$GPU_MEMORY_MB" -ge 3840 ] 2>/dev/null; then
        # T600 / 4GB VRAM: 14B 모델 기준 16레이어 부분 GPU 오프로딩
        # 나머지 레이어는 CPU RAM 사용 (RAM 16GB+ 필요)
        OLLAMA_GPU_LAYERS=16
        GPU_T600_OPTIMIZED=true
    else
        OLLAMA_GPU_LAYERS=0
    fi

    # T600 경고: nvidia-container-toolkit 미설치 시
    if [ "$GPU_T600_OPTIMIZED" = "true" ] && [ "$NVIDIA_CTK_OK" = "false" ]; then
        echo -e "  ${YELLOW}[WARNING]${NC} nvidia-container-toolkit not detected."
        echo -e "  ${DIM}T600 GPU offloading requires: dnf install -y nvidia-container-toolkit${NC}"
        echo -e "  ${DIM}Ollama will run in CPU-only mode until toolkit is installed.${NC}"
    fi

    AUTO_DOWNLOAD_MODELS="true"
    if [ "$SKIP_MODELS" = "true" ]; then
        AUTO_DOWNLOAD_MODELS="false"
    fi

    determine_model_plan
}

# ============================================================================
# 시스템 정보 출력 (향상)
# ============================================================================
print_system_info() {
    echo ""
    echo -e "${BLUE}${BOLD}============================================================${NC}"
    echo -e "${BLUE}${BOLD}    AI Big Data Analysis Platform - System Detection${NC}"
    echo -e "${BLUE}${BOLD}============================================================${NC}"
    echo ""
    echo -e "${CYAN}[CPU]${NC}"
    echo -e "  Model:   ${GREEN}${CPU_MODEL}${NC}"
    echo -e "  Cores:   ${GREEN}${CPU_CORES}${NC}  |  Arch: ${GREEN}${CPU_ARCH}${NC}  |  Vendor: ${GREEN}${CPU_VENDOR}${NC}"
    echo -e "  SIMD:    ${GREEN}${CPU_SIMD_LEVEL}${NC} (AVX=${CPU_HAS_AVX}, AVX2=${CPU_HAS_AVX2}, AVX512=${CPU_HAS_AVX512})"
    if [ "$CPU_HAS_AVX2" = "false" ]; then
        echo -e "  ${YELLOW}[NOTE]${NC} AVX2 not available. Ollama inference may be slower."
    fi
    echo ""
    echo -e "${CYAN}[Memory]${NC}"
    echo -e "  RAM:     ${GREEN}${RAM_GB}GB${NC} (${RAM_MB}MB)"
    if [ "$SWAP_GB" -gt 0 ] 2>/dev/null; then
        echo -e "  Swap:    ${GREEN}${SWAP_GB}GB${NC}"
    fi
    echo ""
    echo -e "${CYAN}[GPU]${NC}"
    if [ "$GPU_TYPE" = "none" ]; then
        echo -e "  Type:    ${YELLOW}None detected${NC} (CPU-only mode)"
        echo -e "  ${DIM}Ollama will run on CPU. Consider GPU for better performance.${NC}"
    else
        echo -e "  Type:    ${GREEN}${GPU_TYPE^^}${NC}"
        echo -e "  Name:    ${GREEN}${GPU_NAME}${NC}"
        echo -e "  Count:   ${GREEN}${GPU_COUNT}${NC}"
        if [ "$GPU_MEMORY_MB" -gt 0 ] 2>/dev/null; then
            echo -e "  VRAM:    ${GREEN}${GPU_MEMORY_GB}GB${NC} (${GPU_MEMORY_MB}MB)"
        fi
        echo -e "  Details: ${GREEN}${GPU_DETAILS}${NC}"
        echo -e "  Profile: ${GREEN}${GPU_PROFILE}${NC}"
    fi
    echo ""
    echo -e "${CYAN}[Disk]${NC}"
    echo -e "  Total:   ${GREEN}${DISK_TOTAL_GB}GB${NC}  |  Available: ${GREEN}${DISK_AVAIL_GB}GB${NC}"
    echo ""
    echo -e "${CYAN}[Network]${NC}"
    echo -e "  IP:      ${GREEN}${HOSTNAME_IP}${NC}"
    echo -e "  Swarm:   ${GREEN}${SWARM_ACTIVE}${NC} (${SWARM_NODES} nodes)"
    echo ""
    echo -e "${CYAN}[System Tier]${NC}"
    local tier_color=""
    case "$SYSTEM_TIER" in
        enterprise) tier_color="${MAGENTA}" ;;
        ultra)      tier_color="${GREEN}" ;;
        high)       tier_color="${CYAN}" ;;
        medium)     tier_color="${YELLOW}" ;;
        low)        tier_color="${RED}" ;;
    esac
    echo -e "  Tier:    ${tier_color}${BOLD}${SYSTEM_TIER^^}${NC}"
    echo ""
    echo -e "${CYAN}[Inference Configuration]${NC}"
    echo -e "  Ollama Image:    ${GREEN}${OLLAMA_IMAGE}${NC}"
    echo -e "  Ollama Threads:  ${GREEN}${OLLAMA_THREADS}${NC}"
    echo -e "  Ollama Parallel: ${GREEN}${OLLAMA_PARALLEL}${NC}"
    echo -e "  Ollama Context:  ${GREEN}${OLLAMA_CTX}${NC}"
    echo -e "  Ollama Memory:   ${GREEN}${OLLAMA_MEM}${NC}"
    if [ "$GPU_TYPE" != "none" ]; then
        echo -e "  GPU Layers:      ${GREEN}${OLLAMA_GPU_LAYERS}${NC}"
        if [ "$GPU_T600_OPTIMIZED" = "true" ]; then
            echo -e "  ${YELLOW}[T600 Mode]${NC} Partial GPU offloading — ${OLLAMA_GPU_LAYERS} layers on GPU, remaining on CPU RAM"
            echo -e "  ${DIM}OLLAMA_GPU_OVERHEAD=268435456 (256MB reserved to prevent OOM)${NC}"
            if [ "$NVIDIA_CTK_OK" = "false" ]; then
                echo -e "  ${RED}[ACTION REQUIRED]${NC} Install nvidia-container-toolkit for GPU access"
            else
                echo -e "  ${GREEN}[OK]${NC} nvidia-container-toolkit detected"
            fi
        fi
    fi
    echo ""
    echo -e "${CYAN}[Model Plan: ${MODEL_PLAN_DESC}]${NC}"
    echo -e "  Essential:"
    for m in "${MODELS_ESSENTIAL[@]}"; do
        echo -e "    ${GREEN}+${NC} $m"
    done
    if [ ${#MODELS_OPTIONAL[@]} -gt 0 ]; then
        echo -e "  Optional:"
        for m in "${MODELS_OPTIONAL[@]}"; do
            echo -e "    ${DIM}-${NC} $m"
        done
    fi
    echo -e "  ${DIM}Estimated download: ~${ESTIMATED_DOWNLOAD_GB}GB${NC}"
    echo ""
    echo -e "${CYAN}[Resource Allocation]${NC}"
    echo -e "  App:     ${GREEN}${APP_CPU_LIMIT} CPU / ${APP_MEM} RAM${NC} x${APP_REPLICAS}"
    echo -e "  Python:  ${GREEN}${PYTHON_CPU_LIMIT} CPU / ${PYTHON_MEM} RAM${NC} x${PYTHON_REPLICAS} (${PYTHON_WORKERS} workers)"
    echo -e "  PG:      ${GREEN}${PG_CPU_LIMIT} CPU / ${PG_MEM} RAM${NC} (shared_buffers: ${PG_SHARED_BUFFERS})"
    echo -e "  Redis:   ${GREEN}${REDIS_MEM}${NC} (maxmemory: ${REDIS_MAXMEM})"
    echo ""
}

# ============================================================================
# .env 파일 생성
# ============================================================================
generate_env() {
    local backup=""
    if [ -f "$ENV_FILE" ]; then
        backup="${ENV_FILE}.backup.$(date +%Y%m%d%H%M%S)"
        cp "$ENV_FILE" "$backup"
        echo -e "${YELLOW}Existing .env backed up to: $(basename $backup)${NC}"
    fi

    local ollama_internal_host=""
    case "$GPU_TYPE" in
        nvidia) ollama_internal_host="http://ollama-nvidia:11434" ;;
        intel)  ollama_internal_host="http://ollama-intel:11434" ;;
        amd)    ollama_internal_host="http://ollama-amd:11434" ;;
        *)      ollama_internal_host="http://ollama:11434" ;;
    esac

    cat > "$ENV_FILE" << ENVEOF
# =============================================================================
# AI Big Data Analysis Platform - Auto-generated Configuration
# Generated: $(date '+%Y-%m-%d %H:%M:%S')
# System Tier: ${SYSTEM_TIER}
# CPU: ${CPU_MODEL} (${CPU_CORES} cores, ${CPU_SIMD_LEVEL})
# RAM: ${RAM_GB}GB | GPU: ${GPU_TYPE} (${GPU_NAME}, ${GPU_MEMORY_GB}GB VRAM)
# Model Plan: ${MODEL_PLAN_DESC}
# =============================================================================

# ---- Deployment Mode ----
DEPLOY_MODE=${DEPLOY_MODE:-standalone}
SYSTEM_TIER=${SYSTEM_TIER}
GPU_TYPE=${GPU_TYPE}

# ---- Application ----
APP_PORT=37700
# Swarm 모드: Nginx가 외부로 노출하는 포트 (브라우저 접속 포트)
# standalone/dev 모드에서는 APP_PORT를 직접 사용하며 이 값은 무시됩니다
NGINX_PORT=80
NGINX_SSL_PORT=443
NODE_ENV=production
SESSION_SECRET=$(openssl rand -hex 32 2>/dev/null || python3 -c "import secrets; print(secrets.token_hex(32))" 2>/dev/null || echo "change-me-$(date +%s)")
ADMIN_PASSWORD=$(openssl rand -base64 16 2>/dev/null | tr -dc 'A-Za-z0-9!@#$%' | head -c 16 || python3 -c "import secrets, string; print(''.join(secrets.choice(string.ascii_letters+string.digits+'!@#') for _ in range(16)))" 2>/dev/null || echo "Admin$(date +%s | tail -c 8)!")
AUTO_MIGRATE=true
NODE_OPTIONS=--max-old-space-size=${NODE_MAX_MEM}

# ---- PostgreSQL ----
PGUSER=admin
PGPASSWORD=$(openssl rand -hex 16 2>/dev/null || echo "admin_$(date +%s)")
PGDATABASE=bigdata_analysis
PGPORT=35432

# ---- Redis ----
REDIS_PORT=36379
REDIS_MAXMEMORY=${REDIS_MAXMEM}

# ---- Ollama ----
OLLAMA_PORT=11440
OLLAMA_IMAGE=${OLLAMA_IMAGE}
OLLAMA_NUM_THREADS=${OLLAMA_THREADS}
OLLAMA_NUM_PARALLEL=${OLLAMA_PARALLEL}
OLLAMA_NUM_CTX=${OLLAMA_CTX}
OLLAMA_NUM_BATCH=${OLLAMA_BATCH}
OLLAMA_KEEP_ALIVE=5m
OLLAMA_MAX_LOADED_MODELS=${OLLAMA_MAX_MODELS}
OLLAMA_DATA_DIR=./ollama-data
AUTO_DOWNLOAD_MODELS=${AUTO_DOWNLOAD_MODELS}
DOWNLOAD_OPTIONAL_MODELS=false
MODEL_LIST=$(IFS=" "; echo "${MODELS_ESSENTIAL[*]}")

# ---- GPU Configuration ----
$(if [ "$GPU_TYPE" = "nvidia" ]; then
    echo "# NVIDIA GPU: ${GPU_NAME} (${GPU_MEMORY_GB}GB VRAM)"
    if [ "$GPU_T600_OPTIMIZED" = "true" ]; then
        echo "# T600 4GB VRAM: 부분 GPU 오프로딩 모드 (${OLLAMA_GPU_LAYERS}레이어 GPU + CPU RAM 혼용)"
        echo "# 14B 모델 기준: ${OLLAMA_GPU_LAYERS}레이어 GPU 처리, 나머지 CPU RAM 오프로드"
        echo "OLLAMA_NUM_GPU_LAYERS=${OLLAMA_GPU_LAYERS}"
        echo "OLLAMA_FLASH_ATTENTION=1"
        echo "OLLAMA_GPU_OVERHEAD=268435456"
        echo "GPU_T600_OPTIMIZED=true"
        echo "CUDA_VISIBLE_DEVICES=0"
        echo "NVIDIA_VISIBLE_DEVICES=all"
        echo "NVIDIA_DRIVER_CAPABILITIES=compute,utility"
    else
        echo "OLLAMA_NUM_GPU=999"
        echo "OLLAMA_NUM_GPU_LAYERS=${OLLAMA_GPU_LAYERS}"
        echo "OLLAMA_FLASH_ATTENTION=1"
        echo "CUDA_VISIBLE_DEVICES=0"
        echo "NVIDIA_VISIBLE_DEVICES=all"
        echo "NVIDIA_DRIVER_CAPABILITIES=compute,utility"
    fi
elif [ "$GPU_TYPE" = "intel" ]; then
    echo "# OLLAMA_NUM_GPU not set (Intel GPU uses IPEX-LLM)"
    echo "# Intel GPU detected: ${GPU_NAME}"
elif [ "$GPU_TYPE" = "amd" ]; then
    echo "# OLLAMA_NUM_GPU not set (AMD GPU uses ROCm)"
    echo "# AMD GPU detected: ${GPU_NAME}"
else
    echo "# No GPU detected - CPU-only mode"
    echo "# OLLAMA_NUM_GPU=0"
fi)

# ---- Resource Limits ----
OLLAMA_CPU_LIMIT=${OLLAMA_CPU_LIMIT}
OLLAMA_MEMORY_LIMIT=${OLLAMA_MEM}
PG_CPU_LIMIT=${PG_CPU_LIMIT}
PG_MEMORY_LIMIT=${PG_MEM}
REDIS_MEMORY_LIMIT=${REDIS_MEM}
APP_CPU_LIMIT=${APP_CPU_LIMIT}
APP_MEMORY_LIMIT=${APP_MEM}
PYTHON_CPU_LIMIT=${PYTHON_CPU_LIMIT}
PYTHON_MEMORY_LIMIT=${PYTHON_MEM}

# ---- Scaling (Swarm/Orchestration) ----
APP_REPLICAS=${APP_REPLICAS}
PYTHON_REPLICAS=${PYTHON_REPLICAS}
PYTHON_MAX_WORKERS=${PYTHON_WORKERS}
OLLAMA_REPLICAS=1

# ---- Services URLs (Internal Docker Network) ----
OLLAMA_INTERNAL_HOST=${ollama_internal_host}
OLLAMA_HOST=${ollama_internal_host}
PYTHON_STATS_URL=http://python-stats:8000
REDIS_URL=redis://redis:6379

# ---- MLflow Model Tracking (v2.3) ----
MLFLOW_TRACKING_URI=./mlruns
# MLFLOW_TRACKING_URI=http://mlflow:5000   # 외부 MLflow 서버 사용 시 주석 해제

# ---- BullMQ Training Queue (v2.3) ----
# REDIS_URL 이 설정되면 BullMQ가 자동 활성화됩니다.
# Redis 미사용 시 인메모리 큐로 폴백됩니다.

# ---- Language Pipeline (v2.4) ----
# domain_embedding_models, expert_llm_profiles, pipeline_configs, pipeline_runs
# 테이블은 AUTO_MIGRATE=true 시 자동 생성됩니다 (npm run db:push).
LANGUAGE_PIPELINE_ENABLED=true

# ---- BinaryIndexCache OOM 방지 (v2.4) ----
# pgvector 임베딩 인덱스 캐시 로딩 임계값 (비제로 임베딩 개수 조건)
# 100000 미만이면 전체 배치 로딩 건너뜀 → 대규모 임베딩셋 OOM 방지
# 메모리 여유 있을 때 낮출 수 있음 (예: 50000)
BINARY_INDEX_CACHE_THRESHOLD=100000

# ---- Docker Pull Settings ----
DOCKER_PULL_RETRY=3
DOCKER_PULL_TIMEOUT=300
# DOCKER_REGISTRY_MIRROR=

# ---- Optional External Services ----
# OPENAI_API_KEY=
# OPENAI_API_BASE_URL=https://api.openai.com/v1
# OPENAI_MODEL=gpt-4o-mini
# SAS_SERVER_URL=
# R_STATS_API_URL=http://localhost:8787

# ---- Offline/Air-gapped Mode ----
$(if [ "$OFFLINE_MODE" = "true" ]; then
    echo "TRANSFORMERS_OFFLINE=1"
    echo "HF_HUB_OFFLINE=1"
    echo "SKIP_PULL=true"
else
    echo "# TRANSFORMERS_OFFLINE=1"
    echo "# HF_HUB_OFFLINE=1"
fi)
ENVEOF

    echo -e "${GREEN}Environment file generated: .env${NC}"
    log "Generated .env (tier=${SYSTEM_TIER}, gpu=${GPU_TYPE}, profile=${GPU_PROFILE})"
}

# ============================================================================
# 배포 모드 선택
# ============================================================================
select_deploy_mode() {
    echo -e "${BLUE}${BOLD}=== Deployment Mode Selection ===${NC}"
    echo ""
    echo -e "  ${GREEN}1)${NC} ${BOLD}standalone${NC} - Single server (Docker Compose)"
    echo -e "     Best for: Development, small teams (1-20 users)"
    echo ""
    echo -e "  ${GREEN}2)${NC} ${BOLD}swarm${NC}      - Docker Swarm orchestration"
    echo -e "     Best for: Production, scaling (20-300 users)"
    echo -e "     Features: Rolling updates, auto-healing, multi-node"
    echo ""
    echo -e "  ${GREEN}3)${NC} ${BOLD}dev${NC}        - Development with hot-reload"
    echo -e "     Best for: Active development, debugging"
    echo ""

    if [ "$SYSTEM_TIER" = "enterprise" ] || [ "$SYSTEM_TIER" = "ultra" ]; then
        echo -e "  ${CYAN}Recommended: swarm (based on your ${SYSTEM_TIER} tier)${NC}"
    elif [ "$SYSTEM_TIER" = "high" ]; then
        echo -e "  ${CYAN}Recommended: swarm or standalone (based on your ${SYSTEM_TIER} tier)${NC}"
    else
        echo -e "  ${CYAN}Recommended: standalone (based on your ${SYSTEM_TIER} tier)${NC}"
    fi
    echo ""

    if [ -n "${DEPLOY_MODE_ARG:-}" ]; then
        DEPLOY_MODE="$DEPLOY_MODE_ARG"
        echo -e "  Selected: ${GREEN}${DEPLOY_MODE}${NC} (from argument)"
    else
        read -p "  Select mode [1/2/3] (default: 1): " choice
        case "${choice:-1}" in
            1) DEPLOY_MODE="standalone" ;;
            2) DEPLOY_MODE="swarm" ;;
            3) DEPLOY_MODE="dev" ;;
            *) DEPLOY_MODE="standalone" ;;
        esac
    fi
    echo ""
}

# ============================================================================
# 배포 실행
# ============================================================================
execute_deploy() {
    echo -e "${BLUE}${BOLD}=== Deploying in ${DEPLOY_MODE} mode ===${NC}"
    echo ""

    case "$DEPLOY_MODE" in
        standalone)
            echo -e "${CYAN}Starting services with Docker Compose...${NC}"
            bash "$SCRIPT_DIR/deploy.sh" up
            ;;
        swarm)
            echo -e "${CYAN}Deploying to Docker Swarm...${NC}"
            bash "$SCRIPT_DIR/deploy.sh" swarm-deploy
            ;;
        dev)
            echo -e "${CYAN}Starting development environment...${NC}"
            bash "$SCRIPT_DIR/deploy.sh" dev
            ;;
    esac
}

# ============================================================================
# Ollama 서버 대기 및 모델 다운로드
# ============================================================================
wait_for_ollama_ready() {
    local ollama_port="${OLLAMA_PORT:-11440}"
    local ollama_url="http://localhost:${ollama_port}"
    local max_wait=300
    local waited=0

    echo -e "${CYAN}Waiting for Ollama server to be ready (max ${max_wait}s)...${NC}"

    if ! docker ps --format '{{.Names}}' 2>/dev/null | grep -E 'bigdata-ollama' | grep -v 'setup' | head -1 | grep -q .; then
        echo -e "${YELLOW}No Ollama container found running${NC}"
        return 1
    fi

    while [ $waited -lt $max_wait ]; do
        if curl -sf "${ollama_url}/api/tags" > /dev/null 2>&1; then
            echo -e "${GREEN}Ollama server is ready (${waited}s)${NC}"
            return 0
        fi

        local container_status
        container_status=$(docker ps --filter "status=running" --format '{{.Names}} {{.Status}}' 2>/dev/null | grep -E 'bigdata-ollama(-nvidia|-intel|-amd)?[[:space:]]' | grep -v 'setup' | head -1)
        if [ -z "$container_status" ]; then
            echo -e "${YELLOW}Ollama container stopped unexpectedly${NC}"
            echo -e "${DIM}Check logs: docker logs \$(docker ps -a --filter 'name=bigdata-ollama' --format '{{.Names}}' | grep -v setup | head -1)${NC}"
            return 1
        fi

        sleep 5
        waited=$((waited + 5))
        if [ $((waited % 30)) -eq 0 ]; then
            echo -e "  ${DIM}Waiting... (${waited}s / ${max_wait}s) - Container: ${container_status}${NC}"
        fi
    done

    echo -e "${YELLOW}Ollama server not ready after ${max_wait}s${NC}"
    echo -e "${DIM}Check: docker logs bigdata-ollama${NC}"
    echo -e "${DIM}Models will be downloaded by ollama-setup container or manually later.${NC}"
    return 1
}

download_model_via_api() {
    local api_url="$1"
    local model="$2"
    local desc="$3"

    echo -e "  ${CYAN}Downloading:${NC} ${model} ${DIM}(${desc})${NC}"

    if curl -sf "${api_url}/api/tags" 2>/dev/null | grep -q "\"name\":\"${model}\""; then
        echo -e "  ${GREEN}Already installed:${NC} ${model}"
        return 0
    fi

    local response
    response=$(curl -s --max-time 3600 -X POST "${api_url}/api/pull" \
        -H "Content-Type: application/json" \
        -d "{\"name\":\"${model}\",\"stream\":false}" 2>&1)

    if echo "$response" | grep -q '"status":"success"'; then
        echo -e "  ${GREEN}Downloaded:${NC} ${model}"
        return 0
    elif echo "$response" | grep -q '"error"'; then
        local error
        error=$(echo "$response" | grep -o '"error":"[^"]*"' | head -1 | cut -d'"' -f4)
        echo -e "  ${RED}Failed:${NC} ${model} - ${error}"
        return 1
    else
        local last_line
        last_line=$(echo "$response" | tail -1)
        if echo "$last_line" | grep -qE 'pulling|verifying|writing|success'; then
            echo -e "  ${GREEN}Downloaded:${NC} ${model}"
            return 0
        fi
        echo -e "  ${YELLOW}Uncertain:${NC} ${model}"
        return 1
    fi
}

download_models() {
    if [ "$SKIP_MODELS" = "true" ]; then
        echo -e "${YELLOW}Model download skipped (--no-models)${NC}"
        return 0
    fi

    if [ "$OFFLINE_MODE" = "true" ]; then
        echo -e "${YELLOW}Offline mode: skipping model download${NC}"
        echo -e "${DIM}Pre-load models into ollama-data/ directory before deployment.${NC}"
        return 0
    fi

    echo ""
    echo -e "${BLUE}${BOLD}=== Language Model Installation ===${NC}"
    echo -e "  Plan:     ${GREEN}${MODEL_PLAN_DESC}${NC}"
    echo -e "  Models:   ${GREEN}${#MODELS_ESSENTIAL[@]} essential${NC} + ${DIM}${#MODELS_OPTIONAL[@]} optional${NC}"
    echo -e "  Download: ${GREEN}~${ESTIMATED_DOWNLOAD_GB}GB${NC}"
    echo ""

    if ! wait_for_ollama_ready; then
        echo -e "${YELLOW}Skipping direct model download.${NC}"
        echo -e "${DIM}The ollama-setup container will download models automatically.${NC}"
        echo -e "${DIM}Or run manually: ./scripts/pull-ollama-models.sh${NC}"
        return 0
    fi

    local ollama_port="${OLLAMA_PORT:-11440}"
    local ollama_url="http://localhost:${ollama_port}"
    local total=${#MODELS_ESSENTIAL[@]}
    local current=0
    local failed=0

    echo -e "${CYAN}Downloading essential models (${total})...${NC}"
    echo ""

    local model_descs=(
        "nomic-embed-text:latest|RAG Embedding"
        "qwen2.5:32b-instruct|Korean Main (32B)"
        "phi4:14b|Statistics/Math (14B)"
        "qwen2.5:7b-instruct|General Purpose (7B)"
        "qwen2.5:3b-instruct|Intent Classification (3B)"
        "llama3.3:70b-q4_0|Max Performance (70B)"
        "deepseek-r1:8b|Reasoning (8B)"
        "mistral:7b|General Lightweight (7B)"
    )

    for model in "${MODELS_ESSENTIAL[@]}"; do
        current=$((current + 1))
        local desc=""
        for md in "${model_descs[@]}"; do
            local md_name="${md%%|*}"
            local md_desc="${md#*|}"
            if [ "$md_name" = "$model" ]; then
                desc="$md_desc"
                break
            fi
        done
        [ -z "$desc" ] && desc="Language Model"

        echo -e "  [${current}/${total}] ${model}"
        if ! download_model_via_api "$ollama_url" "$model" "$desc"; then
            failed=$((failed + 1))
        fi
    done

    echo ""
    if [ $failed -eq 0 ]; then
        echo -e "${GREEN}All essential models downloaded successfully!${NC}"
    else
        echo -e "${YELLOW}${failed} model(s) failed to download.${NC}"
        echo -e "${DIM}Retry: ./scripts/pull-ollama-models.sh${NC}"
    fi

    if [ ${#MODELS_OPTIONAL[@]} -gt 0 ]; then
        echo ""
        echo -e "${DIM}Optional models available:${NC}"
        for m in "${MODELS_OPTIONAL[@]}"; do
            echo -e "  ${DIM}- ${m}${NC}"
        done
        echo -e "${DIM}Download: ./scripts/pull-ollama-models.sh --all${NC}"
    fi

    sync_models_with_app
}

install_python_packages() {
    echo ""
    echo -e "${BLUE}${BOLD}=== Python Analytics 패키지 설치 ===${NC}"
    echo -e "${DIM}python-stats 컨테이너에 MLflow/Optuna 패키지를 설치합니다...${NC}"
    echo ""

    local container="bigdata-python-stats"
    local max_wait=120
    local waited=0

    while [ $waited -lt $max_wait ]; do
        if docker ps --filter "name=${container}" --filter "status=running" --format "{{.Names}}" 2>/dev/null | grep -q "$container"; then
            break
        fi
        sleep 5
        waited=$((waited + 5))
        if [ $((waited % 30)) -eq 0 ]; then
            echo -e "  ${DIM}Waiting for ${container}... (${waited}s)${NC}"
        fi
    done

    if ! docker ps --filter "name=${container}" --filter "status=running" --format "{{.Names}}" 2>/dev/null | grep -q "$container"; then
        echo -e "  ${YELLOW}[WARN]${NC} ${container} 컨테이너가 실행 중이 아닙니다."
        echo -e "  ${DIM}이미지 리빌드로 설치됩니다: docker compose build --no-cache python-stats${NC}"
        return 0
    fi

    local packages="mlflow==2.19.0 optuna==4.2.1 lightgbm==4.6.0"
    echo -e "  ${CYAN}설치 중:${NC} ${packages}"

    if docker exec "$container" pip install --no-cache-dir $packages 2>&1 | tail -5; then
        echo -e "  ${GREEN}[OK]${NC} Python 패키지 설치 완료"
    else
        echo -e "  ${YELLOW}[WARN]${NC} pip install 실패. 이미지를 재빌드하세요:"
        echo -e "  ${DIM}docker compose build --no-cache python-stats && docker compose up -d python-stats${NC}"
    fi
    echo ""
}

# ============================================================================
# DB 마이그레이션 (language pipeline 4개 테이블 + pgvector 확장)
# ============================================================================
run_db_migration() {
    echo ""
    echo -e "${BLUE}${BOLD}=== Database Migration (v2.4) ===${NC}"
    echo -e "${DIM}Language Pipeline 테이블: domain_embedding_models, expert_llm_profiles, pipeline_configs, pipeline_runs${NC}"
    echo ""

    local app_container="bigdata-app"
    local max_wait=120
    local waited=0

    # app 컨테이너 대기
    while [ $waited -lt $max_wait ]; do
        if docker ps --filter "name=${app_container}" --filter "status=running" --format "{{.Names}}" 2>/dev/null | grep -q "$app_container"; then
            break
        fi
        sleep 5
        waited=$((waited + 5))
        if [ $((waited % 30)) -eq 0 ]; then
            echo -e "  ${DIM}Waiting for app container... (${waited}s)${NC}"
        fi
    done

    if ! docker ps --filter "name=${app_container}" --filter "status=running" --format "{{.Names}}" 2>/dev/null | grep -q "$app_container"; then
        echo -e "  ${YELLOW}[WARN]${NC} App container not running. Running migration locally..."
        # 로컬 실행 시도 (개발 환경)
        if command -v npm &>/dev/null && [ -f "package.json" ]; then
            if npm run db:push --force 2>&1 | tail -5; then
                echo -e "  ${GREEN}[OK]${NC} DB migration 완료 (로컬)"
            else
                echo -e "  ${YELLOW}[WARN]${NC} DB migration 실패. 수동 실행: npm run db:push --force"
            fi
        else
            echo -e "  ${DIM}[SKIP] npm 미설치. 수동 마이그레이션 필요:${NC}"
            echo -e "  ${DIM}  docker exec ${app_container} npm run db:push --force${NC}"
        fi
        return
    fi

    echo -e "  ${CYAN}실행 중:${NC} docker exec ${app_container} npm run db:push --force"
    if docker exec "$app_container" npm run db:push --force 2>&1 | tail -10; then
        echo -e "  ${GREEN}[OK]${NC} Language Pipeline DB 테이블 마이그레이션 완료"
        echo -e "  ${DIM}pgvector extension, domain_embedding_models, expert_llm_profiles, pipeline_configs, pipeline_runs${NC}"
    else
        echo -e "  ${YELLOW}[WARN]${NC} DB migration 실패. 수동 실행:"
        echo -e "  ${DIM}  docker exec ${app_container} npm run db:push --force${NC}"
    fi
    echo ""
}

sync_models_with_app() {
    local app_port="${APP_PORT:-37700}"
    local app_url="http://localhost:${app_port}"

    echo ""
    echo -e "${CYAN}Syncing models with application database...${NC}"

    local max_attempts=6
    local attempt=1
    while [ $attempt -le $max_attempts ]; do
        if curl -sf "${app_url}/api/models" > /dev/null 2>&1; then
            break
        fi
        sleep 5
        attempt=$((attempt + 1))
    done

    local sync_result
    sync_result=$(curl -s -X POST "${app_url}/api/models/sync" -H "Content-Type: application/json" 2>/dev/null || echo "")
    if echo "$sync_result" | grep -q '"success":true'; then
        local added updated
        added=$(echo "$sync_result" | grep -o '"added":[0-9]*' | grep -o '[0-9]*' || echo "0")
        updated=$(echo "$sync_result" | grep -o '"updated":[0-9]*' | grep -o '[0-9]*' || echo "0")
        echo -e "${GREEN}DB sync complete: ${added} added, ${updated} updated${NC}"
    else
        echo -e "${DIM}DB sync skipped (app not ready). Sync from Admin panel later.${NC}"
    fi
}

# ============================================================================
# 설치 후 안내 (향상)
# ============================================================================
print_post_install() {
    echo ""
    echo -e "${BLUE}${BOLD}============================================================${NC}"
    echo -e "${BLUE}${BOLD}    Installation Complete${NC}"
    echo -e "${BLUE}${BOLD}============================================================${NC}"
    echo ""
    # Swarm 모드는 Nginx(포트 80)를 통해 접속, standalone/dev는 앱 직접 포트 사용
    local access_url
    local admin_url
    if [ "$DEPLOY_MODE" = "swarm" ]; then
        local nginx_port="${NGINX_PORT:-80}"
        if [ "$nginx_port" = "80" ]; then
            access_url="http://${HOSTNAME_IP}"
        else
            access_url="http://${HOSTNAME_IP}:${nginx_port}"
        fi
        admin_url="${access_url}/admin"
    else
        access_url="http://${HOSTNAME_IP}:${APP_PORT:-37700}"
        admin_url="${access_url}/admin"
    fi

    echo -e "${GREEN}Application URL:${NC} ${access_url}"
    echo ""
    echo -e "${CYAN}[Environment Summary]${NC}"
    echo -e "  System Tier:  ${GREEN}${SYSTEM_TIER^^}${NC}"
    echo -e "  GPU Profile:  ${GREEN}${GPU_PROFILE}${NC} (${GPU_TYPE})"
    echo -e "  Model Plan:   ${GREEN}${MODEL_PLAN_DESC}${NC}"
    echo -e "  Deploy Mode:  ${GREEN}${DEPLOY_MODE}${NC}"
    echo ""
    echo -e "${CYAN}[Quick Commands]${NC}"
    echo "  Status:          ./scripts/deploy.sh status"
    echo "  Logs:            ./scripts/deploy.sh logs [service]"
    echo "  Rolling Update:  ./scripts/deploy.sh rolling"
    echo "  Rollback:        ./scripts/deploy.sh rollback"
    echo ""

    if [ "$DEPLOY_MODE" = "swarm" ]; then
        echo -e "${CYAN}[Swarm Commands]${NC}"
        echo "  Scale App:       ./scripts/deploy.sh swarm-scale app 3"
        echo "  Scale Python:    ./scripts/deploy.sh swarm-scale python-stats 2"
        echo "  Add Worker Node: docker swarm join --token <token> ${HOSTNAME_IP}:2377"
        echo ""
        echo -e "${YELLOW}[Swarm 접속 문제 시 확인 사항]${NC}"
        echo "  1. 서비스 상태:    docker stack services bigdata"
        echo "  2. 서비스 로그:    docker service logs bigdata_nginx"
        echo "                    docker service logs bigdata_app"
        echo "  3. Nginx 포트:     curl http://localhost:${NGINX_PORT:-80}/health"
        echo "  4. 방화벽 확인:    sudo firewall-cmd --list-all  # (CentOS/RHEL)"
        echo "                    sudo ufw status               # (Ubuntu)"
        echo "  5. 앱 직접 테스트: curl http://localhost:${APP_PORT:-37700}/api/health"
        echo "  ※ Swarm 모드는 Nginx 포트(${NGINX_PORT:-80})로 접속합니다."
        echo "    (standalone 모드의 :${APP_PORT:-37700} 포트가 아닙니다)"
        echo ""
    fi

    echo -e "${CYAN}[Admin Access]${NC}"
    local admin_pw
    admin_pw=$(grep "^ADMIN_PASSWORD=" "$ENV_FILE" 2>/dev/null | cut -d= -f2 || echo "(check .env)")
    echo "  Admin password:  ${admin_pw}"
    echo "  Admin panel:     ${admin_url}"
    echo ""

    echo -e "${CYAN}[Model Management]${NC}"
    echo "  List models:     curl http://localhost:${OLLAMA_PORT:-11440}/api/tags"
    echo "  Pull model:      ./scripts/pull-ollama-models.sh --model <name>"
    echo "  Pull all:        ./scripts/pull-ollama-models.sh --all"
    echo "  Sync with app:   curl -X POST ${access_url}/api/models/sync"
    echo ""

    echo -e "${CYAN}[AI Training & MLflow]${NC}"
    echo "  Submit training: curl -X POST ${access_url}/api/models/train \\"
    echo "                        -H 'Content-Type: application/json' \\"
    echo "                        -d '{\"baseModel\":\"qwen2.5:7b\",\"outputName\":\"my-model\",\"trainingMethod\":\"lora\"}'"
    echo "  MLflow runs:     curl ${access_url}/api/python/advanced/mlflow/runs"
    echo "  AutoML tuning:   curl -X POST ${access_url}/api/python/advanced/automl \\"
    echo "                        -H 'Content-Type: application/json' \\"
    echo "                        -d '{\"model_type\":\"xgboost\",\"n_trials\":30,\"data\":[...]}'"
    echo ""

    if [ "$DEPLOY_MODE" = "dev" ]; then
        echo -e "${CYAN}[Development Tips]${NC}"
        echo "  - Edit server/ or client/src/ and changes auto-reload"
        echo "  - Edit python-stats-api/ and uvicorn auto-reloads"
        echo "  - No container rebuild needed for code changes"
        echo ""
    fi

    echo -e "${CYAN}[Language Pipeline (v2.4)]${NC}"
    echo "  Tables created:  domain_embedding_models, expert_llm_profiles"
    echo "                   pipeline_configs, pipeline_runs"
    echo "  Migrate again:   docker exec bigdata-app npm run db:push --force"
    echo "  API routes:      GET/POST /api/language-pipeline/*"
    echo ""

    if [ "$GPU_T600_OPTIMIZED" = "true" ]; then
        echo -e "${CYAN}[NVIDIA T600 GPU Mode]${NC}"
        echo "  VRAM:            ${GPU_MEMORY_GB}GB (${GPU_MEMORY_MB}MB)"
        echo "  Offload Layers:  ${OLLAMA_GPU_LAYERS} layers on GPU, rest on CPU RAM"
        echo "  Overhead Guard:  256MB reserved (OOM 방지)"
        echo "  Flash Attention: enabled"
        echo "  Model Plan:      ${MODEL_PLAN_DESC}"
        if [ "$NVIDIA_CTK_OK" = "false" ]; then
            echo ""
            echo -e "  ${RED}[ACTION]${NC} nvidia-container-toolkit 미설치 — GPU 가속 비활성화 상태"
            echo -e "  설치:  sudo dnf install -y nvidia-container-toolkit  # Rocky/RHEL"
            echo -e "         sudo apt install -y nvidia-container-toolkit  # Ubuntu"
            echo -e "  이후:  sudo systemctl restart docker"
        else
            echo -e "  ${GREEN}[OK]${NC} nvidia-container-toolkit 설치됨"
        fi
        echo ""
    fi

    echo -e "${CYAN}[BinaryIndexCache (v2.4 OOM Fix)]${NC}"
    echo "  Threshold:  100000 non-zero embeddings (배치 로딩 활성화 기준)"
    echo "  Batch size: 50 embeddings/batch (메모리 안전)"
    echo "  Status:     .env BINARY_INDEX_CACHE_THRESHOLD 참조"
    echo ""

    echo -e "${CYAN}[Reconfigure]${NC}"
    echo "  Re-detect resources:  ./scripts/setup.sh"
    echo "  Regenerate .env only: ./scripts/setup.sh --env-only"
    echo "  Skip model download:  ./scripts/setup.sh --no-models"
    echo "  Offline install:      ./scripts/setup.sh --offline"
    echo "  DB migration only:    docker exec bigdata-app npm run db:push --force"
    echo ""
}

# ============================================================================
# Main
# ============================================================================
main() {
    local mode=""
    DEPLOY_MODE_ARG=""

    while [[ $# -gt 0 ]]; do
        case "$1" in
            --info)       mode="info"; shift ;;
            --env-only)   mode="env-only"; shift ;;
            --swarm)      mode="deploy"; DEPLOY_MODE_ARG="swarm"; shift ;;
            --dev)        mode="deploy"; DEPLOY_MODE_ARG="dev"; shift ;;
            --no-models)  SKIP_MODELS=true; shift ;;
            --offline)    OFFLINE_MODE=true; SKIP_MODELS=true; shift ;;
            *)            shift ;;
        esac
    done

    echo -e "${BLUE}${BOLD}"
    echo "  ___  _        ___       _          ___  _       _    __                 "
    echo " | _ )(_) __ _ |   \\  __ | | __ _   | _ \\| | __ _| |_ / _|___  _ _  _ __ "
    echo " | _ \\| |/ _\` || |) |/ _\` ||  _\` |  |  _/| |/ _\` |  _|  _/ _ \\| '_|| '  \\"
    echo " |___/|_|\\__, ||___/ \\__,_| \\__,_|  |_|  |_|\\__,_|\\__|_| \\___/|_|  |_|_|_|"
    echo "         |___/                                                             "
    echo -e "${NC}"

    preflight_checks

    detect_cpu
    detect_ram
    detect_gpu
    detect_disk
    detect_network
    determine_tier
    calculate_settings

    # WSL2 + NVIDIA GPU 감지 시 전용 스크립트 안내
    if grep -qi "microsoft\|WSL" /proc/version 2>/dev/null || \
       [ -f /proc/sys/fs/binfmt_misc/WSLInterop ]; then
        if [ "${GPU_TYPE:-none}" = "nvidia" ]; then
            echo ""
            echo -e "${CYAN}${BOLD}[WSL2 + NVIDIA GPU 감지됨]${NC}"
            echo -e "  WSL2 환경에서 NVIDIA GPU를 사용하려면 전용 스크립트를 실행하세요:"
            echo -e "  ${GREEN}  bash scripts/setup-wsl2-nvidia.sh${NC}"
            echo ""
            echo -e "  일반 setup.sh를 계속 진행하면 CPU 모드로 설치됩니다."
            echo -ne "  WSL2 GPU 설치 스크립트로 이동하시겠습니까? [Y/n]: "
            read -r wsl2_choice
            if [[ "${wsl2_choice:-Y}" =~ ^[Yy]$ ]]; then
                exec bash "$SCRIPT_DIR/setup-wsl2-nvidia.sh"
            fi
            echo ""
        fi
    fi

    case "$mode" in
        info)
            print_system_info
            exit 0
            ;;
        env-only)
            print_system_info
            generate_env
            exit 0
            ;;
        deploy)
            print_system_info
            generate_env
            select_deploy_mode
            execute_deploy
            run_db_migration
            install_python_packages
            download_models
            print_post_install
            ;;
        *)
            print_system_info
            generate_env
            select_deploy_mode
            execute_deploy
            run_db_migration
            install_python_packages
            download_models
            print_post_install
            ;;
    esac
}

main "$@"
