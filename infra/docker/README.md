# infra/docker

Shared Docker assets that don't belong to a single app. Each app's own `Dockerfile` stays next to
its code in `frontend/` and `backend/`; backups run `pg_dump` in the official PostgreSQL image
from [`scripts/backup-db.sh`](../../scripts/backup-db.sh), so nothing extra is needed here yet.
