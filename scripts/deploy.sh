#!/usr/bin/env bash
# Deploy (or roll back) PaviqBiz on the production VM.
#
#   IMAGE_TAG=<git sha> ./scripts/deploy.sh          # deploy that build
#   IMAGE_TAG=<previous sha> ./scripts/deploy.sh     # roll back = deploy the previous build
#
# Steps: pull images → back up the database → run migrations → restart → wait until healthy.
# Stops at the first failure, leaving the running version in place where possible.
set -euo pipefail

: "${IMAGE_TAG:?Set IMAGE_TAG to the image tag (git commit SHA) to deploy}"
cd "$(dirname "$0")/.."
COMPOSE=(docker compose -f docker-compose.prod.yml ${COMPOSE_PROFILES_ARGS:-})
export IMAGE_TAG

if [ "${SKIP_PULL:-false}" != "true" ]; then  # SKIP_PULL=true: images built locally
  echo "==> Pulling images for $IMAGE_TAG"
  "${COMPOSE[@]}" pull backend frontend
fi

if [ "${SKIP_BACKUP:-false}" != "true" ]; then
  echo "==> Backing up the database before migrating"
  set -a; . "${APP_ENV_FILE:-./.env}"; set +a
  ./scripts/backup-db.sh
fi

echo "==> Running database migrations"
"${COMPOSE[@]}" run --rm --no-deps backend alembic upgrade head

echo "==> Starting the new version"
"${COMPOSE[@]}" up -d --remove-orphans

echo "==> Waiting for the API to be ready"
for _ in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:8000/readiness > /dev/null 2>&1 \
     && curl -fsS -o /dev/null http://127.0.0.1:3000/ 2>/dev/null; then
    echo "OK: $IMAGE_TAG is live"
    echo "$IMAGE_TAG $(date -u +%FT%TZ)" >> deployments.log
    exit 0
  fi
  sleep 2
done

echo "ERROR: not healthy after 60s. Recent logs:" >&2
"${COMPOSE[@]}" logs --tail 50 backend frontend >&2
echo "Roll back with: IMAGE_TAG=<previous sha> ./scripts/deploy.sh (see deployments.log)" >&2
exit 1
