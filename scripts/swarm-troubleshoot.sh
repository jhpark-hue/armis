#!/bin/bash
# swarm-troubleshoot.sh - Docker Swarm 배포 문제 진단 스크립트
#
# 사용법:
#   ./scripts/swarm-troubleshoot.sh           # 전체 진단
#   ./scripts/swarm-troubleshoot.sh --fix     # 자동 복구 시도

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

AUTO_FIX="${1:-}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
ENV_FILE="${PROJECT_ROOT}/.env"

ok()   { echo -e "  ${GREEN}[OK]${NC}    $1"; }
warn() { echo -e "  ${YELLOW}[WARN]${NC}  $1"; }
fail() { echo -e "  ${RED}[FAIL]${NC}  $1"; }
info() { echo -e "  ${CYAN}[INFO]${NC}  $1"; }

echo ""
echo -e "${BLUE}${BOLD}============================================================${NC}"
echo -e "${BLUE}${BOLD}    Docker Swarm 배포 문제 진단${NC}"
echo -e "${BLUE}${BOLD}============================================================${NC}"
echo ""

ISSUES=0

# ── 1. .env 파일 확인 ──────────────────────────────────────────────────────────
echo -e "${CYAN}[1] 환경 파일 (.env) 확인${NC}"
if [ -f "$ENV_FILE" ]; then
    ok ".env 파일 존재"
    source "$ENV_FILE" 2>/dev/null || true
else
    fail ".env 파일 없음"
    warn "  → 실행: ./scripts/setup.sh --env-only"
    ISSUES=$((ISSUES + 1))
fi

NGINX_PORT="${NGINX_PORT:-80}"
APP_PORT="${APP_PORT:-37700}"
OLLAMA_PORT="${OLLAMA_PORT:-11440}"
echo ""

# ── 2. Docker Swarm 상태 ────────────────────────────────────────────────────────
echo -e "${CYAN}[2] Docker Swarm 상태${NC}"
if ! command -v docker &>/dev/null; then
    fail "Docker가 설치되지 않았습니다"
    exit 1
fi

if docker info 2>/dev/null | grep -q "Swarm: active"; then
    ok "Docker Swarm 활성화"
else
    fail "Docker Swarm 비활성화"
    info "  → 실행: docker swarm init"
    ISSUES=$((ISSUES + 1))
    if [ "$AUTO_FIX" = "--fix" ]; then
        warn "자동 수정: swarm init 실행..."
        LOCAL_IP=$(hostname -I 2>/dev/null | awk '{print $1}' || echo "127.0.0.1")
        docker swarm init --advertise-addr "$LOCAL_IP" 2>/dev/null || true
        ok "Swarm 초기화 완료"
    fi
fi
echo ""

# ── 3. 노드 레이블 확인 ─────────────────────────────────────────────────────────
echo -e "${CYAN}[3] 노드 레이블 확인 (Ollama 배치 필요)${NC}"
MANAGER_ID=$(docker node ls -q --filter role=manager 2>/dev/null | head -1)
if [ -n "$MANAGER_ID" ]; then
    if docker node inspect "$MANAGER_ID" 2>/dev/null | grep -q '"gpu": "true"'; then
        ok "매니저 노드에 gpu=true 레이블 있음"
    else
        warn "매니저 노드에 gpu=true 레이블 없음 (Ollama 스케줄링 영향)"
        if [ "$AUTO_FIX" = "--fix" ]; then
            warn "자동 수정: gpu=true 레이블 추가 중..."
            docker node update --label-add gpu=true "$MANAGER_ID" 2>/dev/null && ok "레이블 추가 완료" || fail "레이블 추가 실패"
        else
            info "  → 수동 수정: docker node update --label-add gpu=true \$(docker node ls -q --filter role=manager)"
        fi
    fi
else
    warn "Swarm 매니저 노드를 찾을 수 없음"
fi
echo ""

# ── 4. Stack 서비스 상태 ────────────────────────────────────────────────────────
echo -e "${CYAN}[4] bigdata 스택 서비스 상태${NC}"
if docker stack services bigdata &>/dev/null; then
    while IFS= read -r line; do
        svc_name=$(echo "$line" | awk '{print $2}')
        replicas=$(echo "$line" | awk '{print $4}')
        desired=$(echo "$replicas" | cut -d'/' -f2)
        running=$(echo "$replicas" | cut -d'/' -f1)

        if [ "$running" = "$desired" ] && [ "$running" != "0" ]; then
            ok "${svc_name}: ${replicas} 실행 중"
        elif [ "$running" = "0" ]; then
            fail "${svc_name}: ${replicas} (서비스 시작 실패)"
            ISSUES=$((ISSUES + 1))
        else
            warn "${svc_name}: ${replicas} (일부만 실행)"
            ISSUES=$((ISSUES + 1))
        fi
    done < <(docker stack services bigdata --format "{{.ID}} {{.Name}} {{.Mode}} {{.Replicas}}" 2>/dev/null | tail -n +1)
else
    fail "bigdata 스택이 배포되지 않았습니다"
    info "  → 실행: ./scripts/deploy.sh swarm-deploy"
    ISSUES=$((ISSUES + 1))
fi
echo ""

# ── 5. 주요 서비스 로그 확인 ────────────────────────────────────────────────────
echo -e "${CYAN}[5] 오류 로그 확인 (최근 20줄)${NC}"
for svc in nginx app python-stats; do
    full_svc="bigdata_${svc}"
    if docker service ls --format "{{.Name}}" 2>/dev/null | grep -q "^${full_svc}$"; then
        ERR=$(docker service logs "$full_svc" --tail 20 2>&1 | grep -iE "error|fatal|failed|refused|cannot" | head -3 || true)
        if [ -n "$ERR" ]; then
            warn "${svc} 오류 감지:"
            echo "$ERR" | while IFS= read -r l; do echo "     $l"; done
            ISSUES=$((ISSUES + 1))
        else
            ok "${svc}: 오류 없음"
        fi
    fi
done
echo ""

# ── 6. 포트 응답 확인 ──────────────────────────────────────────────────────────
echo -e "${CYAN}[6] 포트 응답 테스트${NC}"

# Nginx 포트 (주 접속 경로)
if curl -sf --max-time 5 "http://localhost:${NGINX_PORT}/health" &>/dev/null; then
    ok "Nginx 포트 ${NGINX_PORT}: 응답 정상 → 브라우저에서 http://$(hostname -I | awk '{print $1}'):${NGINX_PORT} 로 접속"
else
    fail "Nginx 포트 ${NGINX_PORT}: 응답 없음"
    ISSUES=$((ISSUES + 1))
    info "  → Nginx 로그: docker service logs bigdata_nginx"
fi

# 앱 직접 포트 (Swarm에서는 직접 노출하지 않음)
if curl -sf --max-time 3 "http://localhost:${APP_PORT}/api/health" &>/dev/null; then
    ok "앱 포트 ${APP_PORT}: 응답 정상"
else
    info "앱 포트 ${APP_PORT}: 응답 없음 (Swarm 모드에서는 정상 — Nginx를 통해 접속)"
fi
echo ""

# ── 7. 방화벽 확인 ─────────────────────────────────────────────────────────────
echo -e "${CYAN}[7] 방화벽 상태 확인${NC}"
if command -v ufw &>/dev/null; then
    UFW_STATUS=$(ufw status 2>/dev/null | head -1)
    if echo "$UFW_STATUS" | grep -q "active"; then
        if ufw status 2>/dev/null | grep -q "${NGINX_PORT}"; then
            ok "ufw: 포트 ${NGINX_PORT} 허용됨"
        else
            warn "ufw 활성화됨 + 포트 ${NGINX_PORT} 규칙 없음"
            info "  → 수동 수정: sudo ufw allow ${NGINX_PORT}/tcp"
            ISSUES=$((ISSUES + 1))
            if [ "$AUTO_FIX" = "--fix" ]; then
                sudo ufw allow "${NGINX_PORT}/tcp" 2>/dev/null && ok "방화벽 규칙 추가됨" || warn "방화벽 규칙 추가 실패 (sudo 권한 필요)"
            fi
        fi
    else
        ok "ufw 비활성화"
    fi
elif command -v firewall-cmd &>/dev/null; then
    if firewall-cmd --list-ports 2>/dev/null | grep -q "${NGINX_PORT}/tcp"; then
        ok "firewalld: 포트 ${NGINX_PORT} 허용됨"
    else
        warn "firewalld 활성화됨 + 포트 ${NGINX_PORT} 허용 규칙 없음"
        info "  → 수동 수정: sudo firewall-cmd --permanent --add-port=${NGINX_PORT}/tcp && sudo firewall-cmd --reload"
        ISSUES=$((ISSUES + 1))
    fi
else
    info "방화벽 도구(ufw/firewalld) 감지되지 않음"
fi
echo ""

# ── 8. Swarm 포트 리스닝 확인 ──────────────────────────────────────────────────
echo -e "${CYAN}[8] 포트 리스닝 상태 (ss/netstat)${NC}"
if command -v ss &>/dev/null; then
    if ss -tlnp 2>/dev/null | grep -q ":${NGINX_PORT} "; then
        ok "포트 ${NGINX_PORT}: 리스닝 중"
    else
        warn "포트 ${NGINX_PORT}: 리스닝 중 아님 (Nginx가 시작 안 됐을 수 있음)"
        ISSUES=$((ISSUES + 1))
    fi
fi
echo ""

# ── 최종 결과 ──────────────────────────────────────────────────────────────────
echo -e "${BLUE}${BOLD}============================================================${NC}"
if [ "$ISSUES" -eq 0 ]; then
    echo -e "${GREEN}${BOLD}모든 항목 정상! 문제가 감지되지 않았습니다.${NC}"
    echo ""
    LOCAL_IP=$(hostname -I 2>/dev/null | awk '{print $1}' || echo "서버IP")
    echo -e "  접속 URL: ${GREEN}http://${LOCAL_IP}:${NGINX_PORT}${NC}"
else
    echo -e "${RED}${BOLD}${ISSUES}개 문제 감지됨${NC}"
    echo ""
    echo -e "${YELLOW}자동 수정을 시도하려면:${NC}"
    echo "  ./scripts/swarm-troubleshoot.sh --fix"
    echo ""
    echo -e "${YELLOW}전체 재배포가 필요한 경우:${NC}"
    echo "  docker stack rm bigdata && sleep 10"
    echo "  ./scripts/deploy.sh swarm-deploy"
fi
echo -e "${BLUE}${BOLD}============================================================${NC}"
echo ""
