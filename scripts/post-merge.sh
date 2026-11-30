#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

echo "[post-merge] Installing Node.js dependencies from package-lock.json..."
npm ci --no-audit --no-fund

echo "[post-merge] Running deployment checks and building application..."
npm run build

echo "[post-merge] Setup completed successfully."