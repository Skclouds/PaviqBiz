# Architecture

**Principle: simple now, scalable later.** The first target is ~50 businesses with 1–20 staff each.
One API process, one web app, one PostgreSQL database. No microservices, queues, caches or
search clusters until a real requirement appears.

## System overview

```
Browser (mobile / desktop)
   │  HTTPS
   ▼
Cloudflare ──► Nginx (single VM)
                 ├── /            → Next.js  (frontend container)
                 └── /api, /health → FastAPI (backend container)
                                        │  SQL over TLS
                                        ▼
                                  Managed PostgreSQL
```

Locally, Docker Compose runs `frontend`, `backend` and `postgres`; the browser calls the API
directly on `localhost:8000` (CORS allows `localhost:3000`). In production both are on one origin
behind Nginx, so no CORS is needed and auth cookies are first-party.

## Frontend (`frontend/`)

Next.js App Router, TypeScript strict, Tailwind + shadcn/ui.

| Folder               | Holds                                                                    |
| -------------------- | ------------------------------------------------------------------------ |
| `app/(public)`       | Marketing/landing pages (header + footer layout)                         |
| `app/(auth)`         | `/login`, `/signup` (centered card layout)                               |
| `app/(dashboard)`    | Authenticated app (`AppShell`: sidebar on desktop, sheet menu on mobile) |
| `components/ui`      | shadcn/ui primitives (generated; customise via theme tokens)             |
| `components/common`  | PaviqBiz design-system pieces: StatCard, EmptyState, ErrorState, SearchBox, ConfirmDialog, DatePicker, PageHeader |
| `components/layout`  | Logo, headers, footer, AppShell, navigation                              |
| `components/forms`   | Form building blocks (`FormField`)                                       |
| `features/<module>`  | Feature-specific components/hooks (customers, sales, ...)                |
| `services/`          | **All** API communication. `api-client.ts` + one service per feature     |
| `lib/`, `utils/`, `hooks/`, `types/` | Config, formatting (₹, dates), shared hooks, API types   |

Rules: pages are thin and compose feature components; components never call `fetch()` directly
(ESLint enforces this); business logic lives in the backend.

### API client

`services/api-client.ts` centralises base URL, `credentials: "include"` (cookies), JSON encoding,
timeouts (15 s default), and error mapping. Every failure becomes an `ApiError` with
`status`, `code` and a user-safe `message`:

- API error envelope → its `code` / `message`
- Non-JSON failure (e.g. 502 from a proxy) → `HTTP_ERROR`, "Something went wrong. Please try again."
- Network failure → `NETWORK_ERROR`; timeout → `TIMEOUT`

## Backend (`backend/`)

```
Route (app/api/v1/*.py)        HTTP only: parse, call service, shape response
   ↓ Pydantic schemas          (app/schemas)  request validation / response models
Service (app/services)         business rules, permissions, transactions
   ↓
Repository (app/repositories)  SQL via SQLAlchemy — tenant repositories are bound to one
                               organization (TenantRepository) and scope every query
   ↓
PostgreSQL
```

Cross-cutting pieces:

- `core/config.py` — typed settings from env vars; refuses to start in staging/production with a
  weak `SECRET_KEY` or wildcard CORS.
- `core/database.py` — engine (pooled, `pool_pre_ping`), `SessionLocal`, `Base` with a
  constraint naming convention, `get_db` dependency.
- `core/exceptions.py` — `AppError` hierarchy + centralized handlers → consistent error envelope;
  unexpected errors are logged with stack trace and returned as a generic 500.
- `core/logging.py` — JSON logs to stdout.
- `middleware/request_context.py` — request ID (`X-Request-ID`) + one access log line per request.
- `api/health.py` — `/health` (liveness, no DB) and `/readiness` (checks DB).

## Authentication flow

```
Browser ──signup/login──► FastAPI: sets pb_access (15 min), pb_refresh (7 d), pb_session
   │                               (HTTP-only cookies; one auth_sessions row per refresh token)
   ├─ page request ──► Next.js proxy.ts: no pb_session? → redirect to /login?next=…
   ├─ API call ──► get_auth_context:   JWT → session row (live?) → user (active?)
   │               get_tenant_context: session.organization_id → membership → role
   │               require_permission(...) → route → service → repository
   └─ 401 ──► api-client refreshes once (shared by concurrent calls) and retries
```

Frontend: `SessionProvider` (features/auth) loads `/auth/me` for the dashboard, redirects to
`/login` or `/onboarding` when needed, and exposes `useSession()`: user, active business,
`can(permission)`, switch business, reload, logout. UI permission checks only hide controls;
the API enforces every permission itself.

## Transactions

Each request is all-or-nothing: `get_db` rolls back anything uncommitted if the request fails
(for example a new sale is flushed, then its counter payment is rejected). Services commit once,
at the end of a successful operation. Rows that must not be changed concurrently are locked:
the organization row while numbering a sale, the sale row while adding/voiding payments.

## Multi-tenancy model

Shared database, shared schema, **row-level tenant column**:

- Every business-owned table has an indexed `organization_id` foreign key.
- The authenticated user's organization comes from the server-side session/membership — never
  trusted from the request body or query string.
- Business-data repositories subclass `TenantRepository`, which is constructed with the
  verified organization id and builds every query from `scoped()`. There is no method that can
  touch another organization's rows, so an unscoped query can't be written by accident. Fetching another tenant's row by ID returns **404** (not 403) so IDs
  can't be probed.
- Mandatory automated test: user A can never read or modify user B's data.

This fits ~50 tenants comfortably and can later be hardened with PostgreSQL Row-Level Security
without changing the API.

## Future services (designed for, not built)

| Need                          | When it's real                         | Plan                                     |
| ----------------------------- | -------------------------------------- | ---------------------------------------- |
| Background jobs | ✅ Phase 16 | PostgreSQL job queue (`jobs`, claimed with `FOR UPDATE SKIP LOCKED`, exponential backoff, dead-lettering) + one `worker` process with a built-in scheduler (`scheduled_runs`, claimed atomically). No Redis: Postgres is already there, transactional with the data, and ample for this scale. Revisit if job volume reaches thousands per minute |
| Shared rate-limit state | When the API runs more than one process | The login/email limiters are in-process memory; with `WEB_CONCURRENCY=1` that's correct. The worker serves no logins. Move them to Redis or a Postgres table before scaling API processes |
| File storage (receipts, invoices, logos)     | First upload feature            | S3-compatible bucket, pre-signed URLs    |
| AI assistant                  | After core modules are stable          | Calls PaviqBiz APIs as tools — **never** direct DB access |
| WhatsApp                      | After core modules are stable          | Webhook → FastAPI → services → DB        |
