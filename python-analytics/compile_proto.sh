#!/bin/bash

# gRPC Proto 파일 컴파일 스크립트

python -m grpc_tools.protoc \
  -I/app/proto \
  --python_out=/app/app/grpc_server \
  --grpc_python_out=/app/app/grpc_server \
  /app/proto/analytics.proto

echo "Proto 파일 컴파일 완료"
