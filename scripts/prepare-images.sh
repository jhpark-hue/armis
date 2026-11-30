#!/bin/bash
# prepare-images.sh - 폐쇄망(Air-Gapped) 환경용 Docker 이미지 관리 도구
#
# 인터넷이 되는 환경에서 이미지를 다운로드 후 tar로 저장,
# 폐쇄망 서버에서 tar 파일을 로드하여 사용합니다.
#
# 사용법:
#   ./scripts/prepare-images.sh save [--dir /path/to/save] [--profile all|minimal|etl]
#   ./scripts/prepare-images.sh load [--dir /path/to/images]
#   ./scripts/prepare-images.sh pull [--retry 5] [--timeout 120] [--mirror URL]
#   ./scripts/prepare-images.sh list
#   ./scripts/prepare-images.sh verify

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
cd "$PROJECT_ROOT"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

source "$PROJECT_ROOT/.env" 2>/dev/null || true

IMAGE_DIR="${PROJECT_ROOT}/docker-images"
DEFAULT_RETRY=3
DEFAULT_TIMEOUT=120

IMAGES_CORE=(
    "pgvector/pgvector:pg16"
    "redis:7.4-alpine"
    "${OLLAMA_IMAGE:-ollama/ollama:0.5.4}"
    "node:22-bookworm"
    "node:22-bookworm-slim"
    "python:3.12-slim-bookworm"
)

IMAGES_GPU_NVIDIA=(
    "ollama/ollama:latest"
)

IMAGES_GPU_INTEL=(
    "intelanalytics/ipex-llm-inference-cpp-xpu:latest"
)

IMAGES_GPU_AMD=(
    "ollama/ollama:rocm"
)

IMAGES_SWARM=(
    "nginx:1.25-alpine"
)

IMAGES_ETL=(
    "apache/kafka:3.7.0"
    "clickhouse/clickhouse-server:24.3"
    "busybox:1.36"
    "curlimages/curl:latest"
)

IMAGES_UTIL=(
    "curlimages/curl:latest"
)

log() {
    echo -e "$1"
}

image_to_filename() {
    echo "$1" | sed 's/[\/:]/_/g'
}

get_image_list() {
    local profile="${1:-minimal}"
    local gpu_type="${GPU_TYPE:-none}"
    local images=()

    images+=("${IMAGES_CORE[@]}")

    case "$gpu_type" in
        nvidia) images+=("${IMAGES_GPU_NVIDIA[@]}") ;;
        intel)  images+=("${IMAGES_GPU_INTEL[@]}") ;;
        amd)    images+=("${IMAGES_GPU_AMD[@]}") ;;
    esac

    if [ "$profile" = "all" ] || [ "$profile" = "swarm" ]; then
        images+=("${IMAGES_SWARM[@]}")
    fi

    if [ "$profile" = "all" ] || [ "$profile" = "etl" ]; then
        images+=("${IMAGES_ETL[@]}")
    fi

    local unique_images=()
    local seen=""
    for img in "${images[@]}"; do
        if [[ ! "$seen" =~ "|$img|" ]]; then
            unique_images+=("$img")
            seen="${seen}|$img|"
        fi
    done

    echo "${unique_images[@]}"
}

pull_with_retry() {
    local image="$1"
    local max_retry="${2:-$DEFAULT_RETRY}"
    local timeout="${3:-$DEFAULT_TIMEOUT}"
    local mirror="${4:-}"

    local pull_image="$image"
    if [ -n "$mirror" ]; then
        local original_image="$image"
        if [[ "$image" != *"/"* ]]; then
            pull_image="${mirror}/library/${image}"
        elif [[ "$image" == *"/"* ]] && [[ "$image" != *"."* ]]; then
            pull_image="${mirror}/${image}"
        else
            pull_image="$image"
        fi
        log "${CYAN}  미러 사용: $pull_image${NC}"
    fi

    for attempt in $(seq 1 "$max_retry"); do
        log "${BLUE}  [$attempt/$max_retry] Pulling: $pull_image${NC}"

        if timeout "$timeout" docker pull "$pull_image" 2>&1; then
            if [ -n "$mirror" ] && [ "$pull_image" != "$image" ]; then
                docker tag "$pull_image" "$image" 2>/dev/null || true
                log "${CYAN}  Tagged: $pull_image -> $image${NC}"
            fi
            log "${GREEN}  ✅ $image${NC}"
            return 0
        fi

        if [ "$attempt" -lt "$max_retry" ]; then
            local wait_time=$((attempt * 10))
            log "${YELLOW}  ⏳ 재시도 대기 ${wait_time}초...${NC}"
            sleep "$wait_time"
        fi
    done

    log "${RED}  ❌ $image 풀 실패 (${max_retry}회 시도)${NC}"
    return 1
}

cmd_pull() {
    local max_retry="$DEFAULT_RETRY"
    local timeout="$DEFAULT_TIMEOUT"
    local mirror=""
    local profile="minimal"

    while [[ $# -gt 0 ]]; do
        case "$1" in
            --retry)   max_retry="$2"; shift 2 ;;
            --timeout) timeout="$2"; shift 2 ;;
            --mirror)  mirror="$2"; shift 2 ;;
            --profile) profile="$2"; shift 2 ;;
            *) shift ;;
        esac
    done

    local images
    read -ra images <<< "$(get_image_list "$profile")"

    log "${BLUE}=== Docker 이미지 다운로드 ===${NC}"
    log "프로필: ${CYAN}$profile${NC} | 재시도: ${max_retry}회 | 타임아웃: ${timeout}초"
    if [ -n "$mirror" ]; then
        log "레지스트리 미러: ${CYAN}$mirror${NC}"
    fi
    log "대상 이미지: ${#images[@]}개"
    echo ""

    local success=0
    local fail=0
    local failed_images=()

    for image in "${images[@]}"; do
        if pull_with_retry "$image" "$max_retry" "$timeout" "$mirror"; then
            success=$((success + 1))
        else
            fail=$((fail + 1))
            failed_images+=("$image")
        fi
        echo ""
    done

    echo ""
    log "${BLUE}=== 다운로드 결과 ===${NC}"
    log "${GREEN}성공: $success${NC} | ${RED}실패: $fail${NC}"

    if [ ${#failed_images[@]} -gt 0 ]; then
        echo ""
        log "${YELLOW}실패한 이미지:${NC}"
        for img in "${failed_images[@]}"; do
            log "  - $img"
        done
        echo ""
        log "${YELLOW}해결 방법:${NC}"
        log "  1. 네트워크 연결 확인"
        log "  2. 레지스트리 미러 사용: $0 pull --mirror registry.example.com"
        log "  3. 인터넷 가능한 환경에서 이미지 저장: $0 save"
        log "  4. 폐쇄망 서버에서 이미지 로드: $0 load"
        return 1
    fi
}

cmd_save() {
    local save_dir="$IMAGE_DIR"
    local profile="minimal"

    while [[ $# -gt 0 ]]; do
        case "$1" in
            --dir)     save_dir="$2"; shift 2 ;;
            --profile) profile="$2"; shift 2 ;;
            *) shift ;;
        esac
    done

    mkdir -p "$save_dir"

    local images
    read -ra images <<< "$(get_image_list "$profile")"

    log "${BLUE}=== Docker 이미지 저장 (오프라인 배포용) ===${NC}"
    log "프로필: ${CYAN}$profile${NC}"
    log "저장 경로: ${CYAN}$save_dir${NC}"
    log "대상 이미지: ${#images[@]}개"
    echo ""

    for image in "${images[@]}"; do
        local filename=$(image_to_filename "$image")
        local filepath="${save_dir}/${filename}.tar"

        if ! docker image inspect "$image" > /dev/null 2>&1; then
            log "${YELLOW}이미지 없음, pull 시도: $image${NC}"
            if ! docker pull "$image"; then
                log "${RED}❌ $image 풀 실패, 건너뜀${NC}"
                continue
            fi
        fi

        log "${BLUE}저장 중: $image -> ${filename}.tar${NC}"
        docker save "$image" -o "$filepath"

        local size=$(du -h "$filepath" | cut -f1)
        log "${GREEN}✅ $image ($size)${NC}"
    done

    echo ""
    local total_size=$(du -sh "$save_dir" | cut -f1)
    log "${GREEN}=== 저장 완료 ===${NC}"
    log "경로: $save_dir"
    log "총 크기: $total_size"
    echo ""
    log "${CYAN}폐쇄망 서버로 이 폴더를 복사 후 다음 명령 실행:${NC}"
    log "  scp -r $save_dir user@server:/path/to/project/docker-images"
    log "  ./scripts/prepare-images.sh load --dir /path/to/project/docker-images"

    local manifest="${save_dir}/manifest.txt"
    echo "# Docker Image Manifest" > "$manifest"
    echo "# Generated: $(date '+%Y-%m-%d %H:%M:%S')" >> "$manifest"
    echo "# Profile: $profile" >> "$manifest"
    echo "" >> "$manifest"
    for image in "${images[@]}"; do
        local filename=$(image_to_filename "$image")
        if [ -f "${save_dir}/${filename}.tar" ]; then
            local size=$(du -h "${save_dir}/${filename}.tar" | cut -f1)
            echo "${filename}.tar | $image | $size" >> "$manifest"
        fi
    done
    log "매니페스트: $manifest"
}

cmd_load() {
    local load_dir="$IMAGE_DIR"

    while [[ $# -gt 0 ]]; do
        case "$1" in
            --dir) load_dir="$2"; shift 2 ;;
            *) shift ;;
        esac
    done

    if [ ! -d "$load_dir" ]; then
        log "${RED}이미지 디렉토리 없음: $load_dir${NC}"
        log "인터넷 가능한 환경에서 먼저 이미지를 저장하세요:"
        log "  $0 save --dir $load_dir"
        exit 1
    fi

    local tar_files=("$load_dir"/*.tar)
    if [ ! -f "${tar_files[0]}" ]; then
        log "${RED}tar 파일 없음: $load_dir${NC}"
        exit 1
    fi

    log "${BLUE}=== Docker 이미지 로드 (오프라인) ===${NC}"
    log "경로: ${CYAN}$load_dir${NC}"
    log "파일 수: ${#tar_files[@]}개"
    echo ""

    local success=0
    local fail=0

    for tar_file in "${tar_files[@]}"; do
        local basename=$(basename "$tar_file")
        log "${BLUE}로드 중: $basename${NC}"

        if docker load -i "$tar_file" 2>&1; then
            log "${GREEN}✅ $basename${NC}"
            success=$((success + 1))
        else
            log "${RED}❌ $basename${NC}"
            fail=$((fail + 1))
        fi
    done

    echo ""
    log "${GREEN}=== 로드 완료: 성공 $success / 실패 $fail ===${NC}"
}

cmd_list() {
    log "${BLUE}=== 필요 Docker 이미지 목록 ===${NC}"
    echo ""

    log "${BOLD}[Core] 필수 이미지:${NC}"
    for img in "${IMAGES_CORE[@]}"; do
        local status="❌"
        if docker image inspect "$img" > /dev/null 2>&1; then
            status="✅"
        fi
        log "  $status $img"
    done

    echo ""
    log "${BOLD}[GPU - NVIDIA]:${NC}"
    for img in "${IMAGES_GPU_NVIDIA[@]}"; do
        local status="❌"
        if docker image inspect "$img" > /dev/null 2>&1; then status="✅"; fi
        log "  $status $img"
    done

    log "${BOLD}[GPU - Intel]:${NC}"
    for img in "${IMAGES_GPU_INTEL[@]}"; do
        local status="❌"
        if docker image inspect "$img" > /dev/null 2>&1; then status="✅"; fi
        log "  $status $img"
    done

    log "${BOLD}[GPU - AMD]:${NC}"
    for img in "${IMAGES_GPU_AMD[@]}"; do
        local status="❌"
        if docker image inspect "$img" > /dev/null 2>&1; then status="✅"; fi
        log "  $status $img"
    done

    echo ""
    log "${BOLD}[Swarm] 오케스트레이션:${NC}"
    for img in "${IMAGES_SWARM[@]}"; do
        local status="❌"
        if docker image inspect "$img" > /dev/null 2>&1; then status="✅"; fi
        log "  $status $img"
    done

    echo ""
    log "${BOLD}[ETL] 데이터 파이프라인:${NC}"
    for img in "${IMAGES_ETL[@]}"; do
        local status="❌"
        if docker image inspect "$img" > /dev/null 2>&1; then status="✅"; fi
        log "  $status $img"
    done
}

cmd_verify() {
    log "${BLUE}=== Docker 이미지 검증 ===${NC}"
    echo ""

    local profile="${1:-minimal}"
    local images
    read -ra images <<< "$(get_image_list "$profile")"

    local present=0
    local missing=0
    local missing_images=()

    for image in "${images[@]}"; do
        if docker image inspect "$image" > /dev/null 2>&1; then
            local size=$(docker image inspect "$image" --format='{{.Size}}' 2>/dev/null)
            local size_mb=$((size / 1024 / 1024))
            log "${GREEN}  ✅ $image (${size_mb}MB)${NC}"
            present=$((present + 1))
        else
            log "${RED}  ❌ $image (없음)${NC}"
            missing=$((missing + 1))
            missing_images+=("$image")
        fi
    done

    echo ""
    log "결과: ${GREEN}$present 설치됨${NC} / ${RED}$missing 미설치${NC}"

    if [ ${#missing_images[@]} -gt 0 ]; then
        echo ""
        log "${YELLOW}미설치 이미지 다운로드:${NC}"
        log "  $0 pull --profile $profile"
        log ""
        log "${YELLOW}또는 오프라인 로드:${NC}"
        log "  $0 load --dir ./docker-images"
        return 1
    else
        log "${GREEN}모든 필요 이미지가 준비되어 있습니다.${NC}"
    fi
}

cmd_help() {
    echo ""
    echo -e "${BLUE}prepare-images.sh - 폐쇄망 Docker 이미지 관리 도구${NC}"
    echo ""
    echo -e "${GREEN}이미지 다운로드 (인터넷 환경):${NC}"
    echo "  pull                          기본 이미지 다운로드 (재시도 포함)"
    echo "  pull --mirror REGISTRY_URL    사설 레지스트리 미러 사용"
    echo "  pull --retry 5 --timeout 180  재시도/타임아웃 설정"
    echo "  pull --profile all            모든 이미지 다운로드"
    echo ""
    echo -e "${GREEN}오프라인 배포:${NC}"
    echo "  save [--dir PATH]             이미지를 tar 파일로 저장"
    echo "  save --profile all            모든 프로필 이미지 저장"
    echo "  load [--dir PATH]             tar 파일에서 이미지 로드"
    echo ""
    echo -e "${GREEN}확인:${NC}"
    echo "  list                          필요 이미지 목록 및 설치 상태"
    echo "  verify [PROFILE]              프로필별 이미지 검증"
    echo ""
    echo -e "${GREEN}프로필:${NC}"
    echo "  minimal   필수 이미지만 (postgres, redis, ollama, node, python)"
    echo "  swarm     minimal + nginx (오케스트레이션용)"
    echo "  etl       minimal + kafka, clickhouse (데이터 파이프라인용)"
    echo "  all       모든 이미지"
    echo ""
    echo -e "${GREEN}사용 예시 (폐쇄망 배포):${NC}"
    echo ""
    echo "  # Step 1: 인터넷 환경에서 이미지 저장"
    echo "  ./scripts/prepare-images.sh pull --profile all"
    echo "  ./scripts/prepare-images.sh save --profile all --dir ./docker-images"
    echo ""
    echo "  # Step 2: 폐쇄망 서버로 복사"
    echo "  scp -r ./docker-images user@air-gapped-server:/opt/bigdata/docker-images"
    echo ""
    echo "  # Step 3: 폐쇄망 서버에서 로드"
    echo "  ./scripts/prepare-images.sh load --dir ./docker-images"
    echo "  ./scripts/prepare-images.sh verify"
    echo ""
    echo -e "${GREEN}사용 예시 (사설 레지스트리 미러):${NC}"
    echo "  # Harbor, Nexus 등 사설 레지스트리를 미러로 사용"
    echo "  ./scripts/prepare-images.sh pull --mirror harbor.internal.com/proxy"
    echo ""
}

case "${1:-help}" in
    pull)    shift; cmd_pull "$@" ;;
    save)    shift; cmd_save "$@" ;;
    load)    shift; cmd_load "$@" ;;
    list)    cmd_list ;;
    verify)  cmd_verify "${2:-minimal}" ;;
    help|--help|-h) cmd_help ;;
    *)
        echo -e "${RED}알 수 없는 명령: $1${NC}"
        cmd_help
        exit 1
        ;;
esac
