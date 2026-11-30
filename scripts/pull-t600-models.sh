#!/bin/bash
# pull-t600-models.sh
# NVIDIA Quadro T600 4GB VRAM 최적화 모델 다운로드 스크립트
#
# T600 스펙: Turing 아키텍처, 4GB GDDR6, CUDA 7.5
#
# 사용법:
#   bash scripts/pull-t600-models.sh              # 필수 모델 (VRAM 내 확실히 동작)
#   bash scripts/pull-t600-models.sh --all        # 필수 + 7B 모델 (VRAM 한계 도전)
#   bash scripts/pull-t600-models.sh --embed-only # 임베딩 모델만
#   bash scripts/pull-t600-models.sh --list       # 권장 모델 목록만 출력
#
# VRAM 용량별 모델 용량 가이드 (Ollama 기준 실측치):
#   nomic-embed-text   274MB  → RAG 임베딩 전용 (필수)
#   qwen2.5:0.5b       397MB  → 의도 분류 전용 (최경량)
#   qwen2.5:1.5b       988MB  → 빠른 응답 (경량)
#   gemma2:2b-instruct 1.7GB  → Google 소형 모델
#   qwen2.5:3b         2.0GB  → 한국어 메인 (추천)
#   phi3.5:mini        2.3GB  → 추론 특화
#   llama3.2:3b        2.0GB  → Meta 소형
#   deepseek-r1:1.5b   1.1GB  → 추론 특화 증류 모델
#   qwen2.5:7b-q4_0    4.1GB  → VRAM 초과 위험 (CPU 오프로드 필요)

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
cd "$PROJECT_DIR"

source "$PROJECT_DIR/.env" 2>/dev/null || true

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
BOLD='\033[1m'
DIM='\033[2m'
NC='\033[0m'

PULL_ALL=false
EMBED_ONLY=false
LIST_ONLY=false
for arg in "$@"; do
  case $arg in
    --all)        PULL_ALL=true ;;
    --embed-only) EMBED_ONLY=true ;;
    --list)       LIST_ONLY=true ;;
  esac
done

OLLAMA_PORT="${OLLAMA_PORT:-11440}"
OLLAMA_API_URL="http://localhost:${OLLAMA_PORT}"

# ══════════════════════════════════════════════════════════
# 모델 목록 출력
# ══════════════════════════════════════════════════════════
print_model_list() {
  echo ""
  echo -e "${BOLD}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
  echo -e "${BOLD}  NVIDIA Quadro T600 4GB VRAM 권장 모델 목록${NC}"
  echo -e "${BOLD}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
  echo ""
  echo -e "${GREEN}【필수 모델 - VRAM 안전 범위, 반드시 설치】${NC}"
  echo ""
  echo -e "  ${CYAN}nomic-embed-text:latest${NC}       274MB  RAG 임베딩 (문서 검색 필수)"
  echo -e "  ${CYAN}qwen2.5:3b-instruct${NC}           2.0GB  한국어 메인 대화 모델 (강력 추천)"
  echo -e "  ${CYAN}qwen2.5:1.5b-instruct${NC}         988MB  의도 분류 / 경량 작업"
  echo -e "  ${CYAN}phi3.5:mini-instruct${NC}           2.3GB  논리 추론 / 코드 분석"
  echo -e "  ${CYAN}deepseek-r1:1.5b${NC}              1.1GB  수학/추론 증류 모델"
  echo -e "  ${CYAN}gemma2:2b-instruct${NC}            1.7GB  Google 소형 모델 (안정적)"
  echo -e "  ${CYAN}llama3.2:3b-instruct${NC}          2.0GB  Meta 소형 모델"
  echo ""
  echo -e "${YELLOW}【선택 모델 - VRAM 한계 수준, 일부 CPU 오프로드 발생 가능】${NC}"
  echo ""
  echo -e "  ${YELLOW}qwen2.5:7b-q4_K_M${NC}            4.1GB  7B 모델 최저 양자화 (VRAM 초과)"
  echo -e "  ${YELLOW}qwen2.5:7b-q3_K_S${NC}            3.3GB  7B Q3 양자화 (VRAM 내 가능)"
  echo -e "  ${YELLOW}phi3:medium-q4_0${NC}              4.0GB  14B 4비트 (VRAM 한계, 불안정)"
  echo -e "  ${YELLOW}mistral:7b-q3_K_S${NC}             3.6GB  Mistral 7B Q3 (VRAM 한계)"
  echo ""
  echo -e "${RED}【비권장 - T600 4GB에서 실행 불가】${NC}"
  echo ""
  echo -e "  ${RED}qwen2.5:7b-instruct (full)${NC}    4.7GB  VRAM 초과 → OOM"
  echo -e "  ${RED}phi4:14b${NC}                       8.5GB  VRAM 2배 이상 초과"
  echo -e "  ${RED}qwen2.5:32b 이상${NC}              20GB+  불가"
  echo ""
  echo -e "${BOLD}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
  echo ""
  echo -e "  ${DIM}양자화 표기 가이드:${NC}"
  echo -e "  ${DIM}  Q4_K_M: 4비트 중간 품질 (속도↑ 품질↔)  ← T600 권장${NC}"
  echo -e "  ${DIM}  Q3_K_S: 3비트 소형 (속도↑↑ 품질↓)     ← VRAM 절약 최우선${NC}"
  echo -e "  ${DIM}  Q5_K_M: 5비트 고품질 (속도↓ 품질↑)    ← T600에서 부담${NC}"
  echo -e "  ${DIM}  fp16:   반정밀도 (최고 품질, T600 불가) ${NC}"
  echo ""
  echo -e "  ${BOLD}플랫폼 추천 모델 구성 (총 ~8GB 디스크):${NC}"
  echo -e "  ${CYAN}  nomic-embed-text + qwen2.5:3b-instruct + phi3.5:mini-instruct + deepseek-r1:1.5b${NC}"
  echo ""
}

if [ "$LIST_ONLY" = "true" ]; then
  print_model_list
  exit 0
fi

print_model_list

# ══════════════════════════════════════════════════════════
# Ollama API 연결 확인
# ══════════════════════════════════════════════════════════
echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${BOLD}모델 다운로드 시작${NC}"
echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo ""

echo -ne "  Ollama API 연결 확인 중 (${OLLAMA_API_URL}) ..."
for i in {1..10}; do
  if curl -sf "${OLLAMA_API_URL}/api/tags" >/dev/null 2>&1; then
    echo -e " ${GREEN}연결됨${NC}"
    break
  fi
  if [ $i -eq 10 ]; then
    echo -e " ${RED}실패${NC}"
    echo ""
    echo -e "  ${RED}Ollama 서비스가 실행되지 않고 있습니다.${NC}"
    echo -e "  먼저 실행하세요:"
    echo -e "  ${CYAN}  docker compose -f docker-compose.yml -f docker-compose.t600.yml up -d${NC}"
    exit 1
  fi
  echo -n "."
  sleep 3
done

# ══════════════════════════════════════════════════════════
# 모델 다운로드 함수
# ══════════════════════════════════════════════════════════
pull_model() {
  local model="$1"
  local desc="$2"
  local vram="$3"

  echo ""
  echo -e "  ${CYAN}▶ ${model}${NC}  ${DIM}(${vram}) — ${desc}${NC}"

  # 이미 설치 확인
  local existing
  existing=$(curl -sf "${OLLAMA_API_URL}/api/tags" 2>/dev/null | grep -o "\"name\":\"${model}[^\"]*\"" | head -1 || true)
  if [ -n "$existing" ]; then
    echo -e "    ${GREEN}✅ 이미 설치됨${NC}"
    return 0
  fi

  echo -e "    ${DIM}다운로드 중... (크기에 따라 수분 소요)${NC}"

  local response
  response=$(curl -s --max-time 7200 -X POST "${OLLAMA_API_URL}/api/pull" \
    -H "Content-Type: application/json" \
    -d "{\"name\":\"${model}\",\"stream\":false}" 2>&1)

  if echo "$response" | grep -q '"status":"success"'; then
    echo -e "    ${GREEN}✅ 다운로드 완료${NC}"
  elif echo "$response" | grep -q '"error"'; then
    local err
    err=$(echo "$response" | grep -o '"error":"[^"]*"' | head -1 | cut -d'"' -f4)
    echo -e "    ${RED}❌ 실패: ${err}${NC}"
    return 1
  else
    echo -e "    ${YELLOW}⚠️  결과 불확실 — 설치 여부 재확인 중...${NC}"
    sleep 2
    local check
    check=$(curl -sf "${OLLAMA_API_URL}/api/tags" 2>/dev/null | grep -o "\"name\":\"${model}" | head -1 || true)
    if [ -n "$check" ]; then
      echo -e "    ${GREEN}✅ 설치 확인됨${NC}"
    else
      echo -e "    ${RED}❌ 설치 실패${NC}"
      return 1
    fi
  fi
}

# ══════════════════════════════════════════════════════════
# 필수 모델 다운로드
# ══════════════════════════════════════════════════════════
echo -e "${GREEN}【필수 모델】${NC}"

pull_model "nomic-embed-text:latest"    "RAG 임베딩 (문서 검색 필수)"     "274MB"
pull_model "qwen2.5:3b-instruct"        "한국어 메인 대화 모델"            "2.0GB"
pull_model "phi3.5:mini-instruct"       "논리 추론 / 코드 분석"            "2.3GB"
pull_model "deepseek-r1:1.5b"           "수학/추론 증류 모델"              "1.1GB"

if [ "$EMBED_ONLY" = "false" ]; then
  pull_model "qwen2.5:1.5b-instruct"   "의도 분류 / 경량 작업"            "988MB"
  pull_model "gemma2:2b-instruct"      "Google 소형 안정 모델"            "1.7GB"
  pull_model "llama3.2:3b-instruct"    "Meta 소형 모델"                   "2.0GB"
fi

# ══════════════════════════════════════════════════════════
# 선택 모델 (--all 옵션 시만)
# ══════════════════════════════════════════════════════════
if [ "$PULL_ALL" = "true" ]; then
  echo ""
  echo -e "${YELLOW}【선택 모델 — VRAM 한계, CPU 오프로드 발생 가능】${NC}"

  pull_model "qwen2.5:7b-q3_K_S"       "7B Q3 양자화 (VRAM 내 가능)"     "3.3GB"
  pull_model "mistral:7b-q3_K_S"       "Mistral 7B Q3"                    "3.6GB"
fi

# ══════════════════════════════════════════════════════════
# 최종 설치 목록
# ══════════════════════════════════════════════════════════
echo ""
echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${BOLD}설치된 모델 목록${NC}"
echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
curl -sf "${OLLAMA_API_URL}/api/tags" 2>/dev/null | \
  grep -o '"name":"[^"]*"' | sed 's/"name":"//;s/"//' | \
  while read -r name; do
    echo -e "   ${GREEN}✅${NC} $name"
  done

# 앱 DB 동기화
echo ""
echo -e "  ${DIM}애플리케이션 모델 DB 동기화 중...${NC}"
APP_PORT="${APP_PORT:-37700}"
APP_URL="http://localhost:${APP_PORT}"
SYNC=$(curl -s -X POST "${APP_URL}/api/models/sync" -H "Content-Type: application/json" 2>/dev/null || true)
if echo "$SYNC" | grep -q '"success":true'; then
  ADDED=$(echo "$SYNC" | grep -o '"added":[0-9]*' | grep -o '[0-9]*' || echo "0")
  echo -e "  ${GREEN}✅ DB 동기화 완료: ${ADDED}개 추가${NC}"
else
  echo -e "  ${YELLOW}⚠️  DB 동기화 실패 — 앱 접속 후 관리자 패널 > 모델 동기화 버튼을 클릭하세요${NC}"
fi

echo ""
echo -e "${GREEN}${BOLD}✅ T600 모델 설치 완료!${NC}"
echo ""
echo -e "  ${BOLD}모델별 용도 안내:${NC}"
echo -e "  ${CYAN}nomic-embed-text${NC}   → 지식베이스 문서 검색 (RAG 필수)"
echo -e "  ${CYAN}qwen2.5:3b${NC}         → 한국어 대화, 데이터 분석 질문"
echo -e "  ${CYAN}phi3.5:mini${NC}        → 수학/통계 추론, 코드 분석"
echo -e "  ${CYAN}deepseek-r1:1.5b${NC}   → 단계별 논리 추론 (chain-of-thought)"
echo -e "  ${CYAN}gemma2:2b${NC}          → 안정적인 범용 응답"
echo -e "  ${CYAN}llama3.2:3b${NC}        → Meta 공식 소형 모델"
echo ""
echo -e "  ${DIM}GPU 사용률 모니터링: watch -n 2 nvidia-smi${NC}"
echo ""
