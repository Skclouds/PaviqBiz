# Development

## Prerequisites

- Docker Desktop (Compose v2)
- For running apps outside Docker: Node.js 24+, Python 3.13+

## Option A — everything in Docker (simplest)

```bash
cp .env.example .env
docker compose up --build
```

Frontend http://localhost:3000 · API http://localhost:8000 · Swagger http://localhost:8000/docs.
After code changes, rebuild the changed service: `docker compose up --build backend`.

## Option B — database in Docker, apps on your machine (hot reload)

```bash
cp .env.example .env
docker compose up -d postgres
```

Backend (from `backend/`):

```bash
python -m venv .venv
source .venv/bin/activate            # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```

The backend reads the repo-root `.env` automatically (`DATABASE_URL` points at `localhost`).

Frontend (from `frontend/`):

```bash
npm install
npm run dev
```

The frontend reads `NEXT_PUBLIC_API_URL` from the environment; for local dev create
`frontend/.env.local` with `NEXT_PUBLIC_API_URL=http://localhost:8000`.

## Environment variables

All variables are documented in [`.env.example`](../.env.example). Key ones:

| Variable                      | Used by  | Purpose                                                   |
| ----------------------------- | -------- | --------------------------------------------------------- |
| `ENVIRONMENT`                 | backend  | `development` / `test` / `staging` / `production`         |
| `DATABASE_URL`                | backend  | SQLAlchemy URL, `postgresql+psycopg://…`                  |
| `POSTGRES_USER/PASSWORD/DB`   | compose  | Credentials for the local PostgreSQL container            |
| `POSTGRES_PORT`               | compose  | Host port for local PostgreSQL (default 5432)             |
| `SECRET_KEY`                  | backend  | Signing key; 32+ random chars required outside dev        |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | backend  | Access token lifetime (Phase 2)                           |
| `REFRESH_TOKEN_EXPIRE_DAYS`   | backend  | Refresh token lifetime (Phase 2)                          |
| `CORS_ORIGINS`                | backend  | Comma-separated allowed browser origins                   |
| `LOG_LEVEL`                   | backend  | `DEBUG` / `INFO` / `WARNING`                              |
| `NEXT_PUBLIC_API_URL`         | frontend | API origin, **inlined at build time**. Empty in production (same origin) |

`.env` is git-ignored. Never commit real credentials.

## Code quality & tests

Backend (from `backend/`, venv active):

```bash
ruff check .            # lint
ruff format .           # format
mypy app                # strict type checking
pytest                  # tests
# pytest needs PostgreSQL running (docker compose up -d postgres). Tests use a separate
# database "<POSTGRES_DB>_test", created and migrated automatically (override with
# TEST_DATABASE_URL). Each test runs in a transaction that is rolled back.
```

No local Python? `./scripts/backend-check-docker.sh` runs the same checks in a container
(against the compose PostgreSQL).

Security audits (also run in CI):

```bash
pip-audit -r requirements.txt               # backend/, runtime dependencies
npm audit --omit=dev --audit-level=high     # frontend/, shipped dependencies
```

### Background worker

`docker compose up` runs a `worker` container (reminders, email retries, daily cleanup). Outside
Docker, run one pass with `python -m app.worker --once`, keep it running with `python -m app.worker`,
and see what it's doing with `python -m app.worker status`.

### Emails in development

`docker compose up` includes Mailpit: open http://localhost:8025 to read the confirmation, reset and
invitation emails the app sends (with working links). Running the backend outside Docker, emails
are printed to the log instead (`EMAIL_BACKEND=console`). Tests keep them in memory.

### End-to-end tests (Playwright)

They drive a real browser against the running Docker stack, on desktop and phone viewports:

```bash
docker compose up -d --build --wait          # repo root
cd frontend
npx playwright install chromium              # once per machine
npm run e2e                                  # or: npx playwright test --project=desktop
```

Each run signs up a new disposable `e2e-…@example.com` account in your local database.
`E2E_BASE_URL=https://staging.example.com npm run e2e` runs them against another environment.
On failure, screenshots and traces are in `frontend/test-results/`
(`npx playwright show-trace <trace.zip>`).

## Trying the auth flow locally

1. http://localhost:3000/signup → create an account → set up the business → dashboard.
2. Settings → Team → Add member. The person must have signed up first (no email invites yet).
3. Log in as that person to see the restricted STAFF view.
4. Swagger (http://localhost:8000/docs) works too: call `POST /api/v1/auth/login` there; the
   browser keeps the cookies, so later "Try it out" calls are authenticated.

Frontend (from `frontend/`):

```bash
npm run lint            # ESLint (bans raw fetch() outside the api client)
npm run format          # Prettier (+ Tailwind class sorting)
npm run typecheck       # route typegen + tsc --noEmit
npm test                # Vitest + Testing Library
npm run build           # production build
```

`./scripts/check.sh` runs everything that CI runs.

## Trying plans, payments and the admin console locally (Phase 19)

- Settings → **Plan & billing** (owners). In development `PAYMENT_PROVIDER` defaults to `fake`:
  choosing a plan opens a "Test payment" dialog instead of Razorpay. Nothing is charged.
- To try Razorpay's own test mode, set `PAYMENT_PROVIDER=razorpay` with your **test** keys
  (`rzp_test_…`) in `.env`; webhooks need a public HTTPS URL (e.g. a tunnel) to reach you.
- Give your own local account admin access (after confirming its email in Mailpit):
  `docker compose exec backend python -m app.cli platform-admin grant you@example.com --role ADMIN`,
  then open http://localhost:3000/admin.
- To see a trial or period end without waiting, run the lifecycle with a future time from a
  Python shell: `run_lifecycle(db, now)` in `app.services.billing_service`.

## Adding shadcn/ui components

```bash
cd frontend
npx shadcn@latest add <component>
```

Components land in `components/ui`. Restyle through theme tokens in `app/globals.css`
rather than editing generated files where possible.

## Git workflow

- Branches: `main` (production), `develop` (integration), `feature/*`, `bugfix/*`.
- Conventional commits, one concern per commit:
  `feat(customers): add customer CRUD`, `fix(payments): correct partial payment calculation`.
- Open a PR into `develop`; CI must pass before merge.

## Troubleshooting

- **`ports are not available … 5432`** — a local PostgreSQL already uses 5432. Set
  `POSTGRES_PORT=55432` in `.env` and change the port in `DATABASE_URL` to match.
- **Windows: shell script fails in container with `\r` errors** — the repo's `.gitattributes`
  forces LF; re-clone or run `git add --renormalize .`.
- **Windows: Python DLL "filename too long" errors** — the project path is too deep. Clone to a
  short path such as `C:\dev\paviqbiz`.
- **API shows "unreachable" in the site footer** — check `docker compose ps` / `logs backend`, and
  that `CORS_ORIGINS` includes the frontend origin.
