#!/bin/bash
# setup-native-nvidia.sh
# 네이티브 Linux 서버 + NVIDIA GPU 환경 설치 스크립트
# 대상: Ubuntu/Debian 계열 순수 Linux 서버 (WSL2 아님)
# GPU: NVIDIA Quadro T600, RTX 시리즈 등
#
# 사용법:
#   bash scripts/setup-native-nvidia.sh           # 진단 + 자동 설치 + 실행
#   bash scripts/setup-native-nvidia.sh --check   # 진단만 (수정/실행 없음)
#   bash scripts/setup-native-nvidia.sh --t600    # T600 4GB 최적화 설정 적용

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
cd "$PROJECT_DIR"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
BOLD='\033[1m'
DIM='\033[2m'
NC='\033[0m'

CHECK_ONLY=false
T600_MODE=false
for arg in "$@"; do
  case $arg in
    --check) CHECK_ONLY=true ;;
    --t600)  T600_MODE=true ;;
  esac
done

ERRORS=0
FIXES_APPLIED=0

step() { echo -e "\n${CYAN}[$1] $2${NC}"; }
ok()   { echo -e "  ${GREEN}[OK]${NC}   $1"; }
warn() { echo -e "  ${YELLOW}[WARN]${NC} $1"; }
fail() { echo -e "  ${RED}[FAIL]${NC} $1"; ERRORS=$((ERRORS+1)); }
fix()  { echo -e "  ${BLUE}[FIX]${NC}  $1"; FIXES_APPLIED=$((FIXES_APPLIED+1)); }
info() { echo -e "  ${DIM}       $1${NC}"; }

echo ""
echo -e "${BLUE}${BOLD}══════════════════════════════════════════════════════════${NC}"
echo -e "${BLUE}${BOLD}     네이티브 Linux + NVIDIA GPU 설치 스크립트${NC}"
echo -e "${BLUE}${BOLD}══════════════════════════════════════════════════════════${NC}"
echo -e "${DIM}  프로젝트: ${PROJECT_DIR}${NC}"
echo ""

# ══════════════════════════════════════════════════════════
# 0. WSL2 환경 감지 → 잘못된 스크립트 경고
# ══════════════════════════════════════════════════════════
step "0/6" "실행 환경 확인"

if grep -qi "microsoft\|WSL" /proc/version 2>/dev/null || \
   [ -f /proc/sys/fs/binfmt_misc/WSLInterop ]; then
  warn "WSL2 환경이 감지되었습니다!"
  echo -e "  ${YELLOW}WSL2에서는 이 스크립트 대신 아래를 사용하세요:${NC}"
  echo -e "  ${CYAN}  bash scripts/setup-wsl2-nvidia.sh${NC}"
  echo ""
  echo -ne "  계속 진행하시겠습니까? [y/N] "
  read -r CONFIRM
  [ "$CONFIRM" != "y" ] && exit 0
else
  ok "네이티브 Linux 환경 확인됨 (커널: $(uname -r))"
fi

# ══════════════════════════════════════════════════════════
# 1. NVIDIA GPU 확인
# ══════════════════════════════════════════════════════════
step "1/6" "NVIDIA GPU 드라이버 확인"

if ! command -v nvidia-smi &>/dev/null; then
  fail "nvidia-smi 없음 — NVIDIA 드라이버 설치 필요"
  info "Ubuntu 설치 방법:"
  info "  sudo ubuntu-drivers autoinstall"
  info "  또는: sudo apt install nvidia-driver-535"
  info "  설치 후 재부팅 필요"
  echo -e "\n${RED}드라이버 설치 후 다시 실행하세요.${NC}"
  exit 1
fi

GPU_NAME=$(nvidia-smi --query-gpu=name --format=csv,noheader 2>/dev/null | head -1 || echo "Unknown")
DRIVER_VER=$(nvidia-smi --query-gpu=driver_version --format=csv,noheader 2>/dev/null | head -1 || echo "0")
GPU_MEM_MB=$(nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits 2>/dev/null | head -1 | tr -d ' ' || echo "0")
GPU_UTIL=$(nvidia-smi --query-gpu=utilization.gpu --format=csv,noheader 2>/dev/null | head -1 || echo "?")
CUDA_VER=$(nvidia-smi | grep "CUDA Version" | awk '{print $NF}' || echo "Unknown")

ok "GPU:      ${GPU_NAME}"
ok "VRAM:     ${GPU_MEM_MB} MiB"
ok "드라이버: ${DRIVER_VER}"
ok "CUDA:     ${CUDA_VER}"
ok "사용률:   ${GPU_UTIL}"

# T600 감지
if echo "$GPU_NAME" | grep -qi "T600\|T400\|T1000\|T2000"; then
  ok "Quadro T-시리즈 감지 → T600 최적화 모드 활성화"
  T600_MODE=true
fi

# VRAM 4GB 이하 경고
if [ "$GPU_MEM_MB" -lt 4500 ] 2>/dev/null; then
  warn "VRAM ${GPU_MEM_MB}MiB — 4GB 이하: 소형 양자화 모델만 권장"
  info "권장 모델: qwen2.5:3b-instruct (Q4_K_M ~2GB), phi3.5:mini (Q4_K_M ~2.3GB)"
fi

# ══════════════════════════════════════════════════════════
# 2. NVIDIA Container Toolkit 확인 및 설치
# ══════════════════════════════════════════════════════════
step "2/6" "NVIDIA Container Toolkit 확인"

if ! command -v nvidia-ctk &>/dev/null; then
  if [ "$CHECK_ONLY" = "true" ]; then
    fail "nvidia-container-toolkit 미설치"
    info "설치 명령어:"
    info "  curl -fsSL https://nvidia.github.io/libnvidia-container/gpgkey | sudo gpg --dearmor -o /usr/share/keyrings/nvidia-container-toolkit-keyring.gpg"
    info "  curl -s -L https://nvidia.github.io/libnvidia-container/stable/deb/nvidia-container-toolkit.list | sudo tee /etc/apt/sources.list.d/nvidia-container-toolkit.list"
    info "  sudo apt-get update && sudo apt-get install -y nvidia-container-toolkit"
    info "  sudo nvidia-ctk runtime configure --runtime=docker && sudo systemctl restart docker"
  else
    fix "nvidia-container-toolkit 자동 설치 중..."
    curl -fsSL https://nvidia.github.io/libnvidia-container/gpgkey | \
      sudo gpg --dearmor -o /usr/share/keyrings/nvidia-container-toolkit-keyring.gpg 2>/dev/null
    curl -s -L https://nvidia.github.io/libnvidia-container/stable/deb/nvidia-container-toolkit.list | \
      sed 's#deb https://#deb [signed-by=/usr/share/keyrings/nvidia-container-toolkit-keyring.gpg] https://#g' | \
      sudo tee /etc/apt/sources.list.d/nvidia-container-toolkit.list > /dev/null
    sudo apt-get update -qq
    sudo apt-get install -y nvidia-container-toolkit
    ok "nvidia-container-toolkit 설치 완료"
  fi
else
  CTK_VER=$(nvidia-ctk --version 2>/dev/null | head -1 || echo "unknown")
  ok "nvidia-container-toolkit: ${CTK_VER}"
fi

# ══════════════════════════════════════════════════════════
# 3. Docker NVIDIA 런타임 설정 확인
# ══════════════════════════════════════════════════════════
step "3/6" "Docker NVIDIA 런타임 확인"

DOCKER_RUNTIME=$(docker info 2>/dev/null | grep -i "runtimes\|nvidia" | head -3 || echo "")

if echo "$DOCKER_RUNTIME" | grep -qi "nvidia"; then
  ok "Docker NVIDIA 런타임 등록됨"
else
  if [ "$CHECK_ONLY" = "true" ]; then
    fail "Docker에 NVIDIA 런타임 미등록"
    info "sudo nvidia-ctk runtime configure --runtime=docker"
    info "sudo systemctl restart docker"
  else
    fix "Docker NVIDIA 런타임 등록 중..."
    sudo nvidia-ctk runtime configure --runtime=docker
    sudo systemctl restart docker
    sleep 3
    ok "Docker NVIDIA 런타임 등록 완료"
  fi
fi

# Docker GPU 접근 테스트
if docker run --rm --gpus all nvidia/cuda:12.0-base-ubuntu22.04 nvidia-smi -L >/dev/null 2>&1; then
  ok "Docker GPU 접근 테스트 통과"
else
  warn "Docker GPU 접근 테스트 실패 (nvidia-container-toolkit 설치/재시작 필요할 수 있음)"
fi

# ══════════════════════════════════════════════════════════
# 4. .env 파일 T600 최적화 설정 적용
# ══════════════════════════════════════════════════════════
step "4/6" ".env T600 최적화 설정"

ENV_FILE="$PROJECT_DIR/.env"
ENV_EXAMPLE="$PROJECT_DIR/.env.example"

if [ ! -f "$ENV_FILE" ]; then
  if [ -f "$ENV_EXAMPLE" ]; then
    cp "$ENV_EXAMPLE" "$ENV_FILE"
    fix ".env 파일 생성 (.env.example 기반)"
  else
    touch "$ENV_FILE"
    fix ".env 파일 생성 (빈 파일)"
  fi
fi

set_env() {
  local key="$1" val="$2"
  if grep -q "^${key}=" "$ENV_FILE" 2>/dev/null; then
    sed -i "s|^${key}=.*|${key}=${val}|" "$ENV_FILE"
  else
    echo "${key}=${val}" >> "$ENV_FILE"
  fi
}

if [ "$T600_MODE" = "true" ] && [ "$CHECK_ONLY" = "false" ]; then
  set_env "OLLAMA_NUM_GPU"      "999"
  set_env "OLLAMA_NUM_CTX"      "4096"
  set_env "OLLAMA_NUM_BATCH"    "512"
  set_env "OLLAMA_NUM_PARALLEL" "1"
  set_env "OLLAMA_KEEP_ALIVE"   "5m"
  set_env "OLLAMA_FLASH_ATTENTION" "1"
  set_env "OLLAMA_NUM_THREAD"   "4"
  fix "T600 4GB 최적화 환경변수 적용 완료"
  info "CTX=4096, BATCH=512, PARALLEL=1, KEEP_ALIVE=5m"
else
  ok ".env 파일 존재 (변경 없음)"
fi

# ══════════════════════════════════════════════════════════
# 5. 사용해야 할 명령어 안내
# ══════════════════════════════════════════════════════════
step "5/6" "실행 명령어 안내"

echo ""
echo -e "  ${BOLD}오류 원인${NC}"
echo -e "  ${RED}/usr/lib/wsl 마운트 오류${NC}는 WSL2 전용 파일을 네이티브 Linux에서 실행해서 발생합니다."
echo -e "  ${RED}docker-compose.wsl2-nvidia.yml${NC} 대신 ${GREEN}docker-compose.t600.yml${NC} 을 사용하세요."
echo ""
echo -e "  ${BOLD}올바른 실행 명령어:${NC}"
echo -e "  ${CYAN}docker compose -f docker-compose.yml -f docker-compose.t600.yml up -d${NC}"
echo ""
echo -e "  ${BOLD}기존 컨테이너 정리 후 재시작:${NC}"
echo -e "  ${CYAN}docker compose down${NC}"
echo -e "  ${CYAN}docker compose -f docker-compose.yml -f docker-compose.t600.yml up -d${NC}"
echo ""
echo -e "  ${BOLD}T600 최적화 모델 다운로드:${NC}"
echo -e "  ${CYAN}bash scripts/pull-t600-models.sh${NC}"

# ══════════════════════════════════════════════════════════
# 6. 진단 결과 요약
# ══════════════════════════════════════════════════════════
step "6/6" "진단 결과"

if [ $ERRORS -eq 0 ]; then
  echo -e "\n  ${GREEN}${BOLD}✅ 모든 점검 통과${NC}"
  [ $FIXES_APPLIED -gt 0 ] && echo -e "  ${BLUE}   (자동 수정 ${FIXES_APPLIED}건 적용됨)${NC}"
else
  echo -e "\n  ${RED}${BOLD}❌ 점검 실패 ${ERRORS}건${NC}"
  echo -e "  ${YELLOW}위 [FAIL] 항목을 해결 후 다시 실행하세요.${NC}"
fi

if [ "$CHECK_ONLY" = "true" ]; then
  echo ""
  echo -e "  ${YELLOW}--check 모드: 변경사항 없음${NC}"
  exit $ERRORS
fi

# ══════════════════════════════════════════════════════════
# 실행
# ══════════════════════════════════════════════════════════
if [ $ERRORS -gt 0 ]; then
  echo -e "\n${RED}오류 해결 후 다시 실행하세요.${NC}"
  exit 1
fi

echo ""
echo -e "${BLUE}[INFO]${NC} 서비스 시작 중..."
echo -e "${DIM}       (Ollama 이미지 최초 다운로드 시 2~5분 소요)${NC}"
echo ""

docker compose down 2>/dev/null || true
docker compose -f docker-compose.yml -f docker-compose.t600.yml up -d

echo ""
echo -e "${GREEN}${BOLD}══════════════════════════════════════════════════════════${NC}"
echo -e "${GREEN}${BOLD}✅ 설치 완료!${NC}"
echo -e "${GREEN}${BOLD}══════════════════════════════════════════════════════════${NC}"
echo ""

APP_PORT=$(grep "^APP_PORT" "$ENV_FILE" 2>/dev/null | cut -d= -f2 || echo "37700")
OLLAMA_PORT=$(grep "^OLLAMA_PORT" "$ENV_FILE" 2>/dev/null | cut -d= -f2 || echo "11440")
echo -e "  앱 접속:      ${CYAN}http://서버IP:${APP_PORT}${NC}"
echo -e "  Ollama API:   ${CYAN}http://서버IP:${OLLAMA_PORT}${NC}"
echo ""
echo -e "  로그 확인:    ${DIM}docker compose logs -f bigdata-ollama-t600${NC}"
echo -e "  GPU 상태:     ${DIM}watch -n 2 nvidia-smi${NC}"
echo -e "  모델 다운:    ${DIM}bash scripts/pull-t600-models.sh${NC}"
echo ""
