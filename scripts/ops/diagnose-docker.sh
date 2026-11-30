#!/bin/bash

echo "========================================="
echo "Docker 컨테이너 진단 스크립트"
echo "========================================="
echo ""

echo "1. 컨테이너 상태 확인"
echo "---------------------"
docker ps -a | grep -E "CONTAINER|bigdata"
echo ""

echo "2. 애플리케이션 로그 (최근 50줄)"
echo "--------------------------------"
docker compose logs --tail=50 app
echo ""

echo "3. 에러 로그만 필터링"
echo "---------------------"
docker compose logs app 2>&1 | grep -iE "error|fail|exception" | tail -20
echo ""

echo "4. 빌드된 파일 확인"
echo "-------------------"
docker compose exec app ls -la dist/ 2>/dev/null || echo "컨테이너가 실행 중이 아니거나 dist 디렉토리가 없습니다"
echo ""

echo "5. 환경 변수 확인"
echo "-----------------"
docker compose exec app env | grep -E "NODE_ENV|DATABASE_URL|PORT" 2>/dev/null || echo "컨테이너가 실행 중이 아닙니다"
echo ""

echo "6. PostgreSQL 연결 테스트"
echo "-------------------------"
docker compose exec app node -e "const { neon } = require('@neondatabase/serverless'); const sql = neon(process.env.DATABASE_URL); sql\`SELECT 1 as test\`.then(r => console.log('DB 연결 성공:', r)).catch(e => console.error('DB 연결 실패:', e.message));" 2>/dev/null || echo "테스트 실패 - 컨테이너가 실행 중이 아니거나 DB 연결 문제"
echo ""

echo "7. 컨테이너 상세 정보"
echo "---------------------"
docker inspect bigdata-app --format='{{json .State}}' 2>/dev/null | python3 -m json.tool 2>/dev/null || echo "컨테이너 정보를 가져올 수 없습니다"
echo ""

echo "========================================="
echo "진단 완료"
echo "========================================="
