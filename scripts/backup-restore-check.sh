#!/usr/bin/env bash
# Prove a backup is restorable, without touching any real database: restores the dump into a
# throwaway PostgreSQL container and prints the row count of every table. Run it on a recent
# backup every month (and after changing the backup setup).
#
#   ./scripts/backup-restore-check.sh backups/paviqbiz-20261009-020000.dump
set -euo pipefail

file="${1:?Usage: backup-restore-check.sh <backup.dump>}"
PG_IMAGE="${PG_IMAGE:-postgres:17-alpine}"
export MSYS_NO_PATHCONV=1
[ -f "$file" ] || { echo "No such file: $file" >&2; exit 1; }

docker run --rm -i -e POSTGRES_PASSWORD=check -e POSTGRES_DB=restore_check "$PG_IMAGE" sh -c '
  set -e
  cat > /tmp/backup.dump
  docker-entrypoint.sh postgres >/tmp/pg.log 2>&1 &
  until pg_isready -q -U postgres -d restore_check; do sleep 1; done
  sleep 1
  pg_restore --no-owner --no-privileges --exit-on-error -U postgres -d restore_check /tmp/backup.dump
  echo "Restore OK. Rows per table:"
  psql -U postgres -d restore_check -At -F "	" -c "
    SELECT table_name,
           (xpath(\$\$/row/c/text()\$\$, query_to_xml(format(\$\$SELECT count(*) AS c FROM %I\$\$, table_name), false, true, \$\$\$\$)))[1]::text
    FROM information_schema.tables WHERE table_schema = \$\$public\$\$ ORDER BY table_name"
  echo "Migration version: $(psql -U postgres -d restore_check -At -c "SELECT version_num FROM alembic_version")"
' < "$file"
