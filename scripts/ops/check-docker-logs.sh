#!/bin/bash
echo "=== Docker 컨테이너 상태 ==="
docker ps -a | grep bigdata

echo -e "\n=== 애플리케이션 로그 (최근 100줄) ==="
docker compose logs --tail=100 app

echo -e "\n=== 애플리케이션 에러 로그 ==="
docker compose logs app 2>&1 | grep -i error | tail -20

echo -e "\n=== 컨테이너 inspect ==="
docker inspect bigdata-app 2>/dev/null | grep -A 5 "State"
