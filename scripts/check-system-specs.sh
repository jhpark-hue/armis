#!/bin/bash
# 시스템 스펙 체크 스크립트
# 프로필별 최소 요구 사양을 확인하고, 부족하면 해당 서비스를 건너뜁니다.
#
# 사용법:
#   ./scripts/check-system-specs.sh [프로필명]
#   ./scripts/check-system-specs.sh streaming
#   ./scripts/check-system-specs.sh etl
#   ./scripts/check-system-specs.sh all
#
# 반환값:
#   0: 요구 사양 충족 (설치 진행)
#   1: 요구 사양 미충족 (설치 건너뜀)

set -e

# 색상 정의
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# 프로필별 최소 요구 사양 정의
# streaming (Kafka + ClickHouse): 16GB RAM, 8 CPU cores
STREAMING_MIN_RAM_GB=16
STREAMING_MIN_CPU_CORES=8

# etl (Celery workers): 8GB RAM, 4 CPU cores
ETL_MIN_RAM_GB=8
ETL_MIN_CPU_CORES=4

# 기본 서비스 (PostgreSQL, Redis, Ollama, App): 8GB RAM, 4 CPU cores
BASE_MIN_RAM_GB=8
BASE_MIN_CPU_CORES=4

# 시스템 정보 가져오기
get_total_ram_gb() {
  if [[ "$OSTYPE" == "linux-gnu"* ]]; then
    # Linux
    awk '/MemTotal/ {printf "%.0f", $2/1024/1024}' /proc/meminfo
  elif [[ "$OSTYPE" == "darwin"* ]]; then
    # macOS
    sysctl -n hw.memsize | awk '{printf "%.0f", $1/1024/1024/1024}'
  else
    # Windows (WSL) - meminfo 사용
    if [ -f /proc/meminfo ]; then
      awk '/MemTotal/ {printf "%.0f", $2/1024/1024}' /proc/meminfo
    else
      echo "0"
    fi
  fi
}

get_cpu_cores() {
  if [[ "$OSTYPE" == "linux-gnu"* ]] || [[ -f /proc/cpuinfo ]]; then
    # Linux 또는 WSL
    grep -c ^processor /proc/cpuinfo 2>/dev/null || nproc 2>/dev/null || echo "0"
  elif [[ "$OSTYPE" == "darwin"* ]]; then
    # macOS
    sysctl -n hw.ncpu
  else
    echo "0"
  fi
}

get_available_disk_gb() {
  # 현재 디렉토리의 가용 디스크 공간 (GB)
  df -BG . 2>/dev/null | awk 'NR==2 {gsub("G",""); print $4}' || echo "0"
}

# 시스템 정보 수집
TOTAL_RAM_GB=$(get_total_ram_gb)
CPU_CORES=$(get_cpu_cores)
AVAILABLE_DISK_GB=$(get_available_disk_gb)

echo ""
echo -e "${BLUE}=================================================="
echo "🖥️  시스템 스펙 체크"
echo "==================================================${NC}"
echo ""
echo -e "📊 현재 시스템 사양:"
echo -e "   - RAM: ${GREEN}${TOTAL_RAM_GB}GB${NC}"
echo -e "   - CPU: ${GREEN}${CPU_CORES} cores${NC}"
echo -e "   - 디스크 여유 공간: ${GREEN}${AVAILABLE_DISK_GB}GB${NC}"
echo ""

# 인자 확인
PROFILE=${1:-"all"}

check_profile() {
  local profile=$1
  local min_ram=$2
  local min_cpu=$3
  local profile_name=$4
  
  echo -e "${YELLOW}🔍 ${profile_name} 프로필 요구 사양 확인...${NC}"
  echo "   - 최소 RAM: ${min_ram}GB"
  echo "   - 최소 CPU: ${min_cpu} cores"
  
  local ram_ok=1
  local cpu_ok=1
  
  if [ "$TOTAL_RAM_GB" -lt "$min_ram" ]; then
    echo -e "   ${RED}❌ RAM 부족: ${TOTAL_RAM_GB}GB < ${min_ram}GB${NC}"
    ram_ok=0
  else
    echo -e "   ${GREEN}✅ RAM 충족: ${TOTAL_RAM_GB}GB >= ${min_ram}GB${NC}"
  fi
  
  if [ "$CPU_CORES" -lt "$min_cpu" ]; then
    echo -e "   ${RED}❌ CPU 부족: ${CPU_CORES} cores < ${min_cpu} cores${NC}"
    cpu_ok=0
  else
    echo -e "   ${GREEN}✅ CPU 충족: ${CPU_CORES} cores >= ${min_cpu} cores${NC}"
  fi
  
  if [ $ram_ok -eq 1 ] && [ $cpu_ok -eq 1 ]; then
    echo -e "   ${GREEN}✅ ${profile_name} 프로필 설치 가능${NC}"
    echo ""
    return 0
  else
    echo -e "   ${RED}⚠️ ${profile_name} 프로필 설치 건너뜀 (리소스 부족)${NC}"
    echo ""
    return 1
  fi
}

# 결과 저장
STREAMING_OK=0
ETL_OK=0
BASE_OK=0

case "$PROFILE" in
  "streaming")
    if check_profile "streaming" $STREAMING_MIN_RAM_GB $STREAMING_MIN_CPU_CORES "Streaming (Kafka+ClickHouse)"; then
      STREAMING_OK=1
    fi
    ;;
  "etl")
    if check_profile "etl" $ETL_MIN_RAM_GB $ETL_MIN_CPU_CORES "ETL (Celery Workers)"; then
      ETL_OK=1
    fi
    ;;
  "base")
    if check_profile "base" $BASE_MIN_RAM_GB $BASE_MIN_CPU_CORES "기본 서비스"; then
      BASE_OK=1
    fi
    ;;
  "all")
    echo -e "${BLUE}모든 프로필 확인 중...${NC}"
    echo ""
    
    if check_profile "base" $BASE_MIN_RAM_GB $BASE_MIN_CPU_CORES "기본 서비스"; then
      BASE_OK=1
    fi
    
    if check_profile "etl" $ETL_MIN_RAM_GB $ETL_MIN_CPU_CORES "ETL (Celery Workers)"; then
      ETL_OK=1
    fi
    
    if check_profile "streaming" $STREAMING_MIN_RAM_GB $STREAMING_MIN_CPU_CORES "Streaming (Kafka+ClickHouse)"; then
      STREAMING_OK=1
    fi
    ;;
  *)
    echo -e "${RED}알 수 없는 프로필: $PROFILE${NC}"
    echo "사용법: $0 [streaming|etl|base|all]"
    exit 1
    ;;
esac

# 결과 요약 및 권장 명령어 출력
echo -e "${BLUE}=================================================="
echo "📋 설치 권장 명령어"
echo "==================================================${NC}"
echo ""

if [ "$PROFILE" == "all" ]; then
  PROFILES_TO_INSTALL=""
  
  if [ $BASE_OK -eq 0 ]; then
    echo -e "${RED}⚠️ 시스템 사양이 최소 요구 사항을 충족하지 않습니다.${NC}"
    echo "   기본 서비스도 실행하기 어려울 수 있습니다."
    exit 1
  fi
  
  echo -e "${GREEN}기본 서비스: 설치 가능${NC}"
  echo "   docker compose up -d"
  echo ""
  
  if [ $ETL_OK -eq 1 ]; then
    echo -e "${GREEN}ETL 서비스: 설치 가능${NC}"
    echo "   docker compose --profile etl up -d"
    PROFILES_TO_INSTALL="${PROFILES_TO_INSTALL} etl"
  else
    echo -e "${YELLOW}ETL 서비스: 리소스 부족으로 건너뜀${NC}"
  fi
  echo ""
  
  if [ $STREAMING_OK -eq 1 ]; then
    echo -e "${GREEN}Streaming 서비스: 설치 가능${NC}"
    echo "   docker compose --profile streaming up -d"
    PROFILES_TO_INSTALL="${PROFILES_TO_INSTALL} streaming"
  else
    echo -e "${YELLOW}Streaming 서비스: 리소스 부족으로 건너뜀${NC}"
  fi
  echo ""
  
  # 전체 설치 명령어
  if [ -n "$PROFILES_TO_INSTALL" ]; then
    PROFILE_ARGS=$(echo $PROFILES_TO_INSTALL | sed 's/ / --profile /g' | sed 's/^ //')
    echo -e "${BLUE}📌 전체 설치 (가능한 모든 서비스):${NC}"
    echo "   docker compose --profile$PROFILE_ARGS up -d"
  fi
else
  # 단일 프로필 체크
  case "$PROFILE" in
    "streaming")
      [ $STREAMING_OK -eq 1 ] && exit 0 || exit 1
      ;;
    "etl")
      [ $ETL_OK -eq 1 ] && exit 0 || exit 1
      ;;
    "base")
      [ $BASE_OK -eq 1 ] && exit 0 || exit 1
      ;;
  esac
fi

echo ""
echo -e "${BLUE}==================================================${NC}"
