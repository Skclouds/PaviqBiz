#!/usr/bin/env bash
# Back up the PaviqBiz database to a compressed, verified pg_dump file and prune old ones.
#
#   BACKUP_DATABASE_URL=postgresql://user:pass@host:5432/paviqbiz ./scripts/backup-db.sh
#
# Settings (environment variables):
#   BACKUP_DATABASE_URL  required. libpq URL (postgresql://…, not postgresql+psycopg://…).
#                        Add ?sslmode=require for managed PostgreSQL.
#   BACKUP_DIR           where dumps go (default: ./backups). Keep it outside the web root.
#   BACKUP_KEEP_DAYS     delete local dumps older than this (default: 14).
#   BACKUP_DOCKER_NETWORK docker network to run pg_dump in (default: host; the local compose
#                        stack uses paviqbiz_default with host "postgres").
#   BACKUP_UPLOAD_CMD    optional command to copy the dump off the server, with {} replaced by
#                        the file path, e.g. 'aws s3 cp {} s3://my-bucket/paviqbiz/' or
#                        'rclone copy {} remote:paviqbiz'. A backup on the same disk is not a backup.
#   BACKUP_PING_URL      optional URL to request after a successful backup (e.g. a
#                        healthchecks.io check), so you're alerted when backups STOP happening.
#
# pg_dump runs in the official postgres:17 image, so the client always matches the server.
# The password travels as an environment variable, never on the command line.
set -euo pipefail

: "${BACKUP_DATABASE_URL:?Set BACKUP_DATABASE_URL (postgresql://user:pass@host:5432/db)}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
BACKUP_KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
BACKUP_DOCKER_NETWORK="${BACKUP_DOCKER_NETWORK:-host}"
PG_IMAGE="${PG_IMAGE:-postgres:17-alpine}"
export MSYS_NO_PATHCONV=1  # Git Bash on Windows: don't rewrite /paths in docker args

mkdir -p "$BACKUP_DIR"
umask 077  # dumps contain every business's data: owner-readable only
stamp="$(date -u +%Y%m%d-%H%M%S)"
file="$BACKUP_DIR/paviqbiz-$stamp.dump"
tmp="$file.partial"

echo "Backing up to $file ..."
docker run --rm -i --network "$BACKUP_DOCKER_NETWORK" -e BACKUP_DATABASE_URL "$PG_IMAGE" \
  sh -c 'pg_dump --format=custom --compress=6 --no-owner --no-privileges "$BACKUP_DATABASE_URL"' \
  > "$tmp"

# A dump that can't be listed can't be restored: fail loudly instead of keeping it.
if ! docker run --rm -i "$PG_IMAGE" pg_restore --list < "$tmp" > /dev/null; then
  rm -f "$tmp"
  echo "ERROR: backup file is not a valid pg_dump archive" >&2
  exit 1
fi
mv "$tmp" "$file"
echo "OK: $(du -h "$file" | cut -f1) $file"

if [ -n "${BACKUP_UPLOAD_CMD:-}" ]; then
  echo "Uploading off-site ..."
  eval "${BACKUP_UPLOAD_CMD//\{\}/\"$file\"}"
fi

find "$BACKUP_DIR" -name 'paviqbiz-*.dump' -type f -mtime +"$BACKUP_KEEP_DAYS" -print -delete \
  | sed 's/^/Pruned: /'

if [ -n "${BACKUP_PING_URL:-}" ]; then
  curl -fsS -m 10 --retry 3 "$BACKUP_PING_URL" > /dev/null || echo "WARNING: backup ping failed" >&2
fi
