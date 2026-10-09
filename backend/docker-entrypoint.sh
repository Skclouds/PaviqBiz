#!/bin/sh
set -e

# Local/dev convenience. In production, run migrations as an explicit deploy step instead.
if [ "${RUN_MIGRATIONS:-false}" = "true" ]; then
  echo "Running database migrations..."
  alembic upgrade head
fi

exec "$@"
