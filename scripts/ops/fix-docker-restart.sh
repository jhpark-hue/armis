#!/bin/bash

echo "========================================="
echo "Docker 재시작 문제 해결 스크립트"
echo "========================================="
echo ""

echo "Step 1: 기존 컨테이너 완전 제거"
echo "--------------------------------"
docker compose down -v
docker system prune -f
echo "✓ 완료"
echo ""

echo "Step 2: .env 파일 확인"
echo "---------------------"
if [ ! -f .env ]; then
    echo ".env 파일이 없습니다. .env.example을 복사합니다..."
    cp .env.example .env
    echo "✓ .env 파일 생성됨"
else
    echo "✓ .env 파일 존재"
fi

echo ""
echo "현재 .env 설정:"
cat .env | grep -v "^#" | grep -v "^$"
echo ""

echo "Step 3: Docker 이미지 재빌드"
echo "---------------------------"
docker compose build --no-cache --progress=plain
if [ $? -ne 0 ]; then
    echo "❌ 빌드 실패! 로그를 확인하세요."
    exit 1
fi
echo "✓ 빌드 성공"
echo ""

echo "Step 4: 컨테이너 시작"
echo "---------------------"
docker compose up -d
echo "✓ 컨테이너 시작됨"
echo ""

echo "Step 5: 로그 확인 (10초 대기)"
echo "----------------------------"
sleep 10
docker compose logs --tail=30 app
echo ""

echo "Step 6: 컨테이너 상태 확인"
echo "-------------------------"
docker ps | grep -E "CONTAINER|bigdata"
echo ""

APP_STATUS=$(docker inspect -f '{{.State.Status}}' bigdata-app 2>/dev/null)

if [ "$APP_STATUS" = "running" ]; then
    echo "✅ 컨테이너가 정상 실행 중입니다!"
    echo ""
    echo "Step 7: 데이터베이스 스키마 초기화"
    echo "----------------------------------"
    docker compose exec app npm run db:push
    echo ""
    echo "========================================="
    echo "✅ 모든 단계 완료!"
    echo "접속: http://localhost:7700"
    echo "========================================="
else
    echo "❌ 컨테이너가 여전히 재시작 중입니다."
    echo ""
    echo "추가 진단을 위해 다음 명령어를 실행하세요:"
    echo "  ./scripts/ops/diagnose-docker.sh"
    echo ""
    echo "또는 수동으로 로그 확인:"
    echo "  docker compose logs app"
fi
