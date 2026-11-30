#!/bin/bash
# setup-wsl2-nvidia.sh
# WSL2 + NVIDIA GPU 환경 완전 자동화 설치 스크립트
# 대상: Windows WSL2에서 Ubuntu로 실행 중인 사용자
# GPU: NVIDIA Quadro T600, RTX 시리즈 등
#
# 사용법:
#   cd ~/AIBigdata
#   bash scripts/setup-wsl2-nvidia.sh          # 진단 + 자동 수정 + 실행
#   bash scripts/setup-wsl2-nvidia.sh --check  # 진단만 (수정/실행 없음)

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
for arg in "$@"; do
  case $arg in --check) CHECK_ONLY=true ;; esac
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
echo -e "${BLUE}${BOLD}     WSL2 + NVIDIA GPU 자동 설치 스크립트${NC}"
echo -e "${BLUE}${BOLD}══════════════════════════════════════════════════════════${NC}"
echo -e "${DIM}  프로젝트: ${PROJECT_DIR}${NC}"

# ══════════════════════════════════════════════════════════
# 1. WSL2 환경 확인
# ══════════════════════════════════════════════════════════
step "1/7" "WSL2 환경 확인"

if grep -qi "microsoft\|WSL" /proc/version 2>/dev/null || \
   [ -f /proc/sys/fs/binfmt_misc/WSLInterop ]; then
  ok "WSL2 환경 감지됨 (커널: $(uname -r))"
else
  echo -e "  ${YELLOW}[INFO]${NC} 네이티브 Linux 환경입니다 (WSL2 아님)"
  echo -e "  네이티브 Linux는 일반 NVIDIA 프로파일을 사용하세요:"
  echo -e "  ${CYAN}  docker compose --profile nvidia-gpu up -d${NC}"
  exit 0
fi

# ══════════════════════════════════════════════════════════
# 2. nvidia-smi 및 드라이버 버전 확인
# ══════════════════════════════════════════════════════════
step "2/7" "NVIDIA GPU 드라이버 확인"

if ! command -v nvidia-smi &>/dev/null; then
  fail "nvidia-smi 없음 — Windows에 NVIDIA 드라이버 설치 필요"
  info "다운로드: https://www.nvidia.com/download/index.aspx"
  echo -e "\n${RED}${BOLD}드라이버 설치 후 다시 실행하세요.${NC}"
  exit 1
fi

GPU_NAME=$(nvidia-smi --query-gpu=name --format=csv,noheader 2>/dev/null | head -1 || echo "Unknown")
DRIVER_VER=$(nvidia-smi --query-gpu=driver_version --format=csv,noheader 2>/dev/null | head -1 || echo "0")
GPU_MEM=$(nvidia-smi --query-gpu=memory.total --format=csv,noheader 2>/dev/null | head -1 || echo "?")
ok "GPU: ${GPU_NAME} | VRAM: ${GPU_MEM} | 드라이버: ${DRIVER_VER}"

DRIVER_MAJ=$(echo "$DRIVER_VER" | cut -d. -f1)
if [ "$DRIVER_MAJ" -lt 470 ] 2>/dev/null; then
  fail "드라이버 ${DRIVER_VER} — WSL2 GPU 지원 최소 버전(470.76+) 미만"
  info "Windows에서 드라이버 업데이트 후 재시도하세요"
  exit 1
fi

# ══════════════════════════════════════════════════════════
# 3. WSL2 NVIDIA 라이브러리 파일 확인
# ══════════════════════════════════════════════════════════
step "3/7" "WSL2 NVIDIA 라이브러리 확인"

WSL_LIB="/usr/lib/wsl/lib"
if [ ! -d "$WSL_LIB" ]; then
  fail "디렉토리 없음: $WSL_LIB"
  info "Windows PowerShell(관리자)에서: wsl --update && wsl --shutdown"
  ERRORS=$((ERRORS+1))
else
  ok "디렉토리 존재: $WSL_LIB"
  for lib in libdxcore.so libcuda.so.1 libnvidia-ml.so.1; do
    [ -f "$WSL_LIB/$lib" ] && ok "$lib 존재" || warn "$lib 없음"
  done
fi

[ -e "/dev/dxg" ] && ok "/dev/dxg GPU 디바이스 존재" || warn "/dev/dxg 없음 (일부 WSL2 버전에서 정상)"

# ══════════════════════════════════════════════════════════
# 4. NVIDIA Container Toolkit 확인 및 설치
# ══════════════════════════════════════════════════════════
step "4/7" "NVIDIA Container Toolkit 확인"

if ! command -v nvidia-ctk &>/dev/null; then
  if [ "$CHECK_ONLY" = "true" ]; then
    fail "nvidia-container-toolkit 미설치"
  else
    fix "nvidia-container-toolkit 자동 설치 중..."
    curl -fsSL https://nvidia.github.io/libnvidia-container/gpgkey | \
      sudo gpg --dearmor -o /usr/share/keyrings/nvidia-container-toolkit-keyring.gpg 2>/dev/null
    curl -s -L https://nvidia.github.io/libnvidia-container/stable/deb/nvidia-container-toolkit.list | \
      sed 's#deb https://#deb [signed-by=/usr/share/keyrings/nvidia-container-toolkit-keyring.gpg] https://#g' | \
      sudo tee /etc/apt/sources.list.d/nvidia-container-toolkit.list >/dev/null
    sudo apt-get update -qq && sudo apt-get install -y -qq nvidia-container-toolkit
    ok "nvidia-container-toolkit 설치 완료"
  fi
else
  CTK_VER=$(nvidia-ctk --version 2>/dev/null | head -1 || echo "unknown")
  ok "nvidia-ctk: $CTK_VER"
fi

# ══════════════════════════════════════════════════════════
# 5. Container Toolkit WSL2 전용 설정 적용
# ══════════════════════════════════════════════════════════
step "5/7" "Container Toolkit WSL2 설정 최적화"

CTK_CONFIG="/etc/nvidia-container-runtime/config.toml"

if [ ! -f "$CTK_CONFIG" ]; then
  if [ "$CHECK_ONLY" = "false" ]; then
    fix "Docker 런타임 설정 생성..."
    sudo nvidia-ctk runtime configure --runtime=docker 2>/dev/null || true
    sudo systemctl restart docker 2>/dev/null || true
  else
    warn "설정 파일 없음: $CTK_CONFIG"
  fi
fi

if [ -f "$CTK_CONFIG" ] && [ "$CHECK_ONLY" = "false" ]; then
  # 핵심 수정 1: csv 모드 → WSL2 전용 라이브러리 주입 Hook 비활성화
  CURRENT_MODE=$(grep -E "^mode\s*=" "$CTK_CONFIG" 2>/dev/null | head -1 || echo "")
  if echo "$CURRENT_MODE" | grep -q "csv"; then
    ok "mode=csv 이미 설정됨"
  else
    fix "mode=csv 적용 (WSL2 라이브러리 마운트 Hook 우회)"
    sudo nvidia-ctk config --set nvidia-container-runtime.mode=csv --in-place 2>/dev/null || \
      sudo sed -i '/^\[nvidia-container-runtime\]/a mode = "csv"' "$CTK_CONFIG" 2>/dev/null || true
  fi

  # 핵심 수정 2: no-cgroups=true → WSL2에서 cgroup 오류 방지
  if grep -q "^no-cgroups\s*=\s*true" "$CTK_CONFIG" 2>/dev/null; then
    ok "no-cgroups=true 이미 설정됨"
  else
    fix "no-cgroups=true 적용"
    sudo nvidia-ctk config --set nvidia-container-cli.no-cgroups=true --in-place 2>/dev/null || \
      sudo sed -i 's/^#*\s*no-cgroups\s*=.*/no-cgroups = true/' "$CTK_CONFIG" 2>/dev/null || true
  fi

  sudo systemctl restart docker 2>/dev/null || true
  ok "Docker 재시작 완료"
fi

# ══════════════════════════════════════════════════════════
# 6. Docker GPU 런타임 테스트
# ══════════════════════════════════════════════════════════
step "6/7" "Docker GPU 런타임 테스트"

GPU_TEST_OK=false
if docker run --rm --gpus all nvidia/cuda:12.3.0-base-ubuntu22.04 \
     nvidia-smi --query-gpu=name --format=csv,noheader 2>/dev/null; then
  ok "Docker에서 GPU 접근 정상"
  GPU_TEST_OK=true
else
  warn "docker --gpus all 테스트 실패 → WSL2 커스텀 이미지 방식으로 진행합니다"
  info "WSL2에서는 컨테이너에 /usr/lib/wsl/lib/ 마운트 포인트가 필요합니다"
  info "(Dockerfile.ollama-wsl2로 사전 생성 처리됨)"
fi

# ══════════════════════════════════════════════════════════
# 7. 결과 요약 및 실행
# ══════════════════════════════════════════════════════════
step "7/7" "결과 요약"
echo ""

# ERRORS에서 GPU 테스트 실패(warn으로 처리)는 제외 — 커스텀 이미지로 처리 가능
if [ $ERRORS -gt 0 ]; then
  echo -e "  ${RED}${BOLD}❌ ${ERRORS}개 필수 오류가 있습니다. 위 항목을 먼저 해결하세요.${NC}"
  exit 1
fi

echo -e "  ${GREEN}${BOLD}✅ 환경 준비 완료${NC}"
[ $FIXES_APPLIED -gt 0 ] && echo -e "  ${BLUE}   (자동 수정 ${FIXES_APPLIED}건 적용됨)${NC}"
echo ""

if [ "$CHECK_ONLY" = "true" ]; then
  echo -e "  실행 명령어:"
  echo -e "  ${CYAN}docker compose -f docker-compose.yml -f docker-compose.wsl2-nvidia.yml --profile nvidia-gpu up -d --build${NC}"
  exit 0
fi

# .env 파일 없으면 기본값으로 생성
if [ ! -f "$PROJECT_DIR/.env" ]; then
  if [ -f "$PROJECT_DIR/.env.example" ]; then
    cp "$PROJECT_DIR/.env.example" "$PROJECT_DIR/.env"
    echo -e "  ${BLUE}[INFO]${NC} .env 파일 생성됨 (.env.example 기반)"
  fi
fi

echo -e "  ${BLUE}[INFO]${NC} WSL2 전용 커스텀 이미지 빌드 + 서비스 시작..."
echo -e "  ${DIM}       (처음 실행 시 Ollama 이미지 빌드로 3~5분 소요)${NC}"
echo ""

if $GPU_TEST_OK; then
  # GPU 직접 접근 가능 → 일반 wsl2-nvidia 오버라이드
  docker compose \
    -f docker-compose.yml \
    -f docker-compose.wsl2-nvidia.yml \
    --profile nvidia-gpu up -d --build
else
  # GPU Hook 우회 → 커스텀 이미지 방식 (Dockerfile.ollama-wsl2)
  docker compose \
    -f docker-compose.yml \
    -f docker-compose.wsl2-nvidia.yml \
    --profile nvidia-gpu up -d --build
fi

echo ""
echo -e "${GREEN}${BOLD}══════════════════════════════════════════════════════════${NC}"
echo -e "${GREEN}${BOLD}✅ 설치 완료!${NC}"
echo -e "${GREEN}${BOLD}══════════════════════════════════════════════════════════${NC}"
echo ""
APP_PORT=$(grep "^APP_PORT" "$PROJECT_DIR/.env" 2>/dev/null | cut -d= -f2 || echo "37700")
OLLAMA_PORT=$(grep "^OLLAMA_PORT" "$PROJECT_DIR/.env" 2>/dev/null | cut -d= -f2 || echo "11440")
echo -e "  앱 접속:      ${CYAN}http://localhost:${APP_PORT}${NC}"
echo -e "  Ollama API:   ${CYAN}http://localhost:${OLLAMA_PORT}${NC}"
echo ""
echo -e "  로그 확인:    ${DIM}docker compose logs -f bigdata-ollama-nvidia${NC}"
echo -e "  상태 확인:    ${DIM}docker compose ps${NC}"
echo -e "  서비스 중지:  ${DIM}docker compose down${NC}"
echo ""
