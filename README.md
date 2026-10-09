# PaviqBiz

Business management SaaS for small Indian businesses — customers, sales, payments, expenses,
tasks and inventory in one simple app. Built by **PaviqLabs**.

> **Status:** MVP (Phases 1–11), Phase 12 (invoicing & GST), Phase 13 (account management), Phase 14 (suppliers & purchases), Phase 15 (statements & collections), Phase 16 (background worker), Phase 17 (WhatsApp & email to customers), Phase 18 (Hindi/Marathi, installable app) and Phase 19 (plans, billing, admin console) complete. See
> [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) to go live. See [docs/ROADMAP.md](docs/ROADMAP.md).

## Stack

| Layer    | Technology                                                             |
| -------- | ---------------------------------------------------------------------- |
| Frontend | Next.js 16 (App Router) · React 19 · TypeScript (strict) · Tailwind CSS 4 · shadcn/ui |
| Backend  | Python 3.13 · FastAPI · Pydantic 2 · SQLAlchemy 2 · Alembic            |
| Database | PostgreSQL 17                                                          |
| Tooling  | Docker Compose · GitHub Actions · ESLint · Prettier · Vitest · Ruff · mypy · pytest |

One monolithic API, one web app, one database. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Quick start

Requires Docker Desktop (or Docker Engine + Compose v2).

```bash
git clone <repository> paviqbiz
cd paviqbiz
cp .env.example .env
docker compose up --build
```

| What               | URL                              |
| ------------------ | -------------------------------- |
| Frontend           | http://localhost:3000            |
| API                | http://localhost:8000/api/v1/    |
| Swagger UI         | http://localhost:8000/docs       |
| Health (liveness)  | http://localhost:8000/health     |
| Readiness (DB)     | http://localhost:8000/readiness  |

Database migrations run automatically when the backend container starts in development.

**Port 5432 already in use?** (common if PostgreSQL is installed locally) set
`POSTGRES_PORT=55432` in `.env` and update the port in `DATABASE_URL` to match.

## Repository layout

```
paviqbiz/
├── frontend/          Next.js app (app/, components/, features/, services/, ...)
├── backend/           FastAPI app (app/, migrations/, tests/)
├── infra/             nginx/, docker/, deployment/
├── docs/              Architecture, database, API, development, deployment, security, roadmap
├── scripts/           Developer helper scripts
├── .github/workflows/ CI pipeline
├── docker-compose.yml Local stack: postgres + backend + frontend
└── .env.example       All configuration variables, documented
```

## Common commands

```bash
docker compose up --build            # start everything
docker compose logs -f backend       # follow API logs
docker compose exec backend alembic upgrade head
docker compose exec backend alembic downgrade -1
docker compose down                  # stop (keeps database volume)
docker compose down -v               # stop and DELETE local database data
```

Running apps outside Docker, tests and code-quality tools: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Documentation

- [ARCHITECTURE.md](docs/ARCHITECTURE.md) — system design, layers, multi-tenancy model
- [DATABASE.md](docs/DATABASE.md) — schema conventions, migrations, indexing
- [API.md](docs/API.md) — REST conventions, response envelopes, error codes
- [DEVELOPMENT.md](docs/DEVELOPMENT.md) — local setup, environment variables, testing
- [DEPLOYMENT.md](docs/DEPLOYMENT.md) — production topology (Cloudflare → Nginx → containers)
- [SECURITY.md](docs/SECURITY.md) — security baseline and rules
- [ROADMAP.md](docs/ROADMAP.md) — phase plan
