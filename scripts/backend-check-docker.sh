#!/usr/bin/env sh
# Run backend lint, types and tests inside a throwaway python:3.13 container, against the
# PostgreSQL from docker compose (start it first: docker compose up -d postgres).
# Handy on Windows or when you don't want a local Python venv.
# Usage: ./scripts/backend-check-docker.sh
set -e

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck disable=SC1091
. "$ROOT/.env"

# The code is streamed in with tar rather than bind-mounted: avoids Windows path quirks.
tar -C "$ROOT/backend" \
  --exclude=.venv --exclude=__pycache__ --exclude=.mypy_cache --exclude=.ruff_cache \
  --exclude=.pytest_cache -cf - . |
  docker run --rm -i \
    --network paviqbiz_default \
    -e TEST_DATABASE_URL="postgresql+psycopg://${POSTGRES_USER}:${POSTGRES_PASSWORD}@postgres:5432/${POSTGRES_DB}_test" \
    python:3.13-slim sh -c '
      mkdir /app && tar -xf - -C /app && cd /app &&
      pip install -q --root-user-action=ignore -r requirements-dev.txt &&
      ruff check . && ruff format --check . && mypy app tests && pytest -q
    '
