#!/bin/sh
set -e

echo "🔧 Starting Big Data Analysis Platform..."

# Wait for PostgreSQL to be ready with timeout
echo "⏳ Waiting for PostgreSQL at postgres:5432..."
MAX_RETRIES=30
RETRY_COUNT=0
while ! nc -z postgres 5432 2>/dev/null; do
  RETRY_COUNT=$((RETRY_COUNT + 1))
  if [ $RETRY_COUNT -ge $MAX_RETRIES ]; then
    echo "❌ PostgreSQL connection timeout after ${MAX_RETRIES} attempts"
    echo "   Check if PostgreSQL container is running and healthy"
    exit 1
  fi
  echo "   Attempt $RETRY_COUNT/$MAX_RETRIES - PostgreSQL not ready, retrying..."
  sleep 2
done
echo "✅ PostgreSQL is ready!"

# Push database schema (only on first-time setup)
# Use AUTO_MIGRATE=true in .env to enable automatic schema push
if [ "$AUTO_MIGRATE" = "true" ]; then
  echo "📊 Pushing database schema..."
  npm run db:push || {
    echo "⚠️ Warning: Schema push failed. Tables may already exist."
    echo "ℹ️  If you need to force schema changes, run: docker-compose exec app npm run db:push --force"
  }
  echo "✅ Database schema ready!"
else
  echo "ℹ️  AUTO_MIGRATE is not enabled. Skipping schema push."
  echo "ℹ️  To enable: set AUTO_MIGRATE=true in .env"
  echo "ℹ️  Or run manually: docker-compose exec app npm run db:push"
fi

# Start the application
echo "🚀 Starting application..."
exec npm start
