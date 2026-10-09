#!/usr/bin/env bash
# Restore a backup made by backup-db.sh. THIS REPLACES THE TARGET DATABASE'S CONTENTS.
#
#   RESTORE_DATABASE_URL=postgresql://user:pass@host:5432/paviqbiz \
#     ./scripts/restore-db.sh backups/paviqbiz-20261009-020000.dump --yes
#
# Stop the backend first (docker compose stop backend) so nobody writes during the restore,
# and take a fresh backup of the current state before restoring an older one.
# Runs in one transaction: if anything fails, the database is left as it was.
set -euo pipefail

file="${1:?Usage: restore-db.sh <backup.dump> --yes}"
: "${RESTORE_DATABASE_URL:?Set RESTORE_DATABASE_URL (postgresql://user:pass@host:5432/db)}"
RESTORE_DOCKER_NETWORK="${RESTORE_DOCKER_NETWORK:-host}"
PG_IMAGE="${PG_IMAGE:-postgres:17-alpine}"
export MSYS_NO_PATHCONV=1

[ -f "$file" ] || { echo "No such file: $file" >&2; exit 1; }
if [ "${2:-}" != "--yes" ]; then
  echo "This replaces everything in the target database with $file." >&2
  echo "Re-run with --yes as the second argument to continue." >&2
  exit 1
fi

docker run --rm -i --network "$RESTORE_DOCKER_NETWORK" -e RESTORE_DATABASE_URL "$PG_IMAGE" \
  sh -c 'pg_restore --clean --if-exists --no-owner --no-privileges --single-transaction \
         --exit-on-error --dbname "$RESTORE_DATABASE_URL"' < "$file"
echo "Restored $file. Start the backend again and check /readiness."
