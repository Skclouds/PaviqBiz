# infra/deployment

The production deployment lives at the repository root so the scripts and compose file are easy
to find on the server:

- [`docker-compose.prod.yml`](../../docker-compose.prod.yml) and
  [`.env.production.example`](../../.env.production.example)
- [`scripts/deploy.sh`](../../scripts/deploy.sh), backup/restore scripts in [`scripts/`](../../scripts)
- Nginx config in [`infra/nginx/`](../nginx)

Runbook (server setup, release, rollback, backups, monitoring):
[docs/DEPLOYMENT.md](../../docs/DEPLOYMENT.md).
