# PaviqBiz — Project Handoff (state after MVP Phases 1–11)

> **How to use this file:** paste everything below into ChatGPT (or any assistant) as context
> before planning the next development phase.

---

## Prompt

You are helping me plan and build the **next development phase** of **PaviqBiz**, a multi-tenant
SaaS for small Indian businesses (shops, traders, service providers), built by **PaviqLabs**.
The MVP (11 phases) is **complete, tested and production-ready**. Below is an accurate summary of
what exists. Please:

1. Treat this as the source of truth for the current system. Don't propose rebuilding what exists.
2. **Keep the current tech stack.** Don't replace frameworks or add infrastructure (Kubernetes,
   microservices, Kafka, Redis, etc.) unless a feature truly requires it, and say why if so.
   Principle: *simple now, scalable later*.
3. Work **incrementally, one phase at a time**. For each phase: explain the goal, list files to
   create/change, data model + migration changes, API endpoints, UI screens, permission rules,
   tests (backend, frontend, tenant isolation), how to run/verify, and known limitations.
4. Follow the existing conventions (layering, response envelopes, tenant isolation, money
   handling, permissions) described below.
5. Start by proposing a prioritized list of next phases with rationale, then wait for my choice.

---

## 1. Product summary

PaviqBiz lets a small business owner and their staff manage day-to-day operations in one web app
(desktop + mobile browser): customers, sales/billing with GST, payments and dues, expenses,
tasks with reminders, inventory with low-stock alerts, a live dashboard, and accountant-ready
reports. Target: ~50 businesses at launch. Currency INR, timezone Asia/Kolkata, Indian financial
year (April–March), Indian phone numbers and GSTIN.

**Roles:** OWNER (everything) and STAFF (day-to-day work: customers, sales, payments, own
expenses, tasks, receiving stock). Roles map to a permission list, so new roles (ADMIN, MANAGER,
ACCOUNTANT) can be added later without touching routes.

---

## 2. Tech stack (current versions)

| Layer | Technology |
| --- | --- |
| Frontend | Next.js 16.4 (App Router, Turbopack, `cacheComponents`, `output: standalone`), React 19.3, TypeScript (strict), Tailwind CSS v4, shadcn/ui (Radix), react-hook-form + zod 4, sonner (toasts), cmdk (combobox), lucide icons |
| Backend | Python 3.13, FastAPI 0.142, Pydantic 2.13, SQLAlchemy 2.1 (sync), Alembic 1.20, psycopg 3, argon2-cffi, PyJWT |
| Database | PostgreSQL 17 |
| Testing | pytest (real PostgreSQL test DB, savepoint-per-test), Vitest + Testing Library, Playwright (E2E, desktop + mobile) |
| Quality | Ruff (lint + format), mypy strict, ESLint, Prettier, `pip-audit`, `npm audit` |
| DevOps | Docker + Docker Compose (dev and prod), GitHub Actions CI, GHCR images, Nginx reverse proxy, Cloudflare in front |

Notes specific to this Next.js version: `proxy.ts` replaces middleware; pages using
`useSearchParams` are wrapped in `<Suspense>`; visited routes are kept alive (React `<Activity>`),
so dialogs are closed on hide.

---

## 3. Architecture & conventions

**Monorepo:** `frontend/`, `backend/`, `docs/`, `infra/nginx/`, `scripts/`, `.github/workflows/`.

**Backend layering:** `route (app/api/v1) → schema (app/schemas) → service (app/services) →
repository (app/repositories) → model (app/models)`. Business rules live in services; repositories
only query.

**Response shapes:**
- Success: `{ "data": ..., "message": "..." }`
- Paginated: `{ "data": [...], "pagination": { page, page_size, total, total_pages } }`
- Error: `{ "error": { "code": "...", "message": "...", "details": [{field, message}] } }` (422 field
  errors map to form fields in the UI)

**Multi-tenancy (strict):**
- The active business comes from the server-side session, **never** from a client-sent
  `organization_id`.
- `TenantRepository` binds every query to the organization. Another tenant's record ids return
  404 (or the same 422 field error as "not found").
- Every module has cross-tenant tests (`backend/tests/test_tenant_isolation.py`).

**Auth:**
- Three HTTP-only cookies: a 15-minute access JWT (user + session id); a refresh token that is
  rotated, stored as a SHA-256 hash, with reuse detection that revokes the whole family; and a
  `pb_session` hint cookie used by `proxy.ts` for redirects.
- The session row, membership and role are re-checked on every request.
- CSRF protection: Origin check plus SameSite=Lax.
- Passwords hashed with Argon2id.

**Permissions:** enum in `app/core/permissions.py` (e.g. `sales:create`, `expenses:view_all`,
`inventory:adjust`, `reports:view`). Routes use `require_permission(...)`. The frontend calls
`can("...")` from the session.

**Money & quantities:**
- Money is `NUMERIC(12,2)`, sent as strings (`"1250.00"`). Quantities are `NUMERIC(12,3)`.
- Line totals use ROUND_HALF_UP; prices exclude GST.
- The frontend preview does exact BigInt (paise) maths with the same rules. The server always
  recalculates.

**Time:**
- Timestamps are set by the app (UTC).
- "Today" for business dates follows `BUSINESS_TIMEZONE=Asia/Kolkata`.

**Requests are all-or-nothing:** the DB session rolls back on any exception.

**Concurrency:**
- Row locks on the organization row (sale numbering), the sale row (payments) and products
  (stock, locked in id order).

**Audit:** `activity_logs` records important actions. Notifications are channel-agnostic: in-app
today, designed to deliver via WhatsApp/email later.

**Frontend structure:**
- `app/` (route groups `(public)`, `(auth)`, `(dashboard)`).
- `features/<module>/` holds components, schemas and tests.
- `services/*-service.ts` call the API through `services/api-client.ts`; raw `fetch` is banned
  elsewhere by ESLint. The client refreshes the session once on a 401.
- `types/*.ts` mirror the backend schemas.
- Shared UI lives in `components/common` and `components/ui`.

---

## 4. Modules built (Phases 1–10)

| # | Module | What it does |
| --- | --- | --- |
| 1 | **Foundation** | Monorepo, Docker Compose (Postgres + API + web), config via env, JSON logging with request IDs, `/health` + `/readiness`, Alembic, CI, docs |
| 2 | **Auth & businesses** | Signup, login, logout, refresh, sessions, onboarding (create business), multiple businesses per user with switching, team members (add, change role, remove), business settings, activity feed, login rate limiting |
| 3 | **Customers** | CRUD, archive/restore, search, filters, pagination, Indian phone normalisation (+91), GSTIN validation, customer detail with sales and dues |
| 4 | **Products & Sales** | Product/service catalogue (price before GST, GST rate, unit, SKU, HSN). Sales with line items, discounts, per-line GST, auto-numbering (S-0001), walk-in or customer, due date, edit (replace) and cancel with reason, payment at the counter |
| 5 | **Payments** | Record partial/full payments (Cash, UPI, Card, Bank transfer, Cheque, Other), void with reason, payment status (Unpaid/Partial/Paid), outstanding and overdue amounts, payments list and summary |
| 6 | **Expenses** | Expenses with categories (11 defaults per business, manageable), GST input amount, payee, method, reference. Staff see only their own; owners see all. Summary by category and method |
| 7 | **Tasks & notifications** | Tasks with priority, status, due date, assignee, linked customer, reminders. In-app notification bell (assignment + reminders). Reminders are dispatched atomically when anyone polls (no worker yet) |
| 8 | **Inventory** | Per-product stock tracking (opening stock, reorder level). Append-only stock ledger (OPENING, RECEIVED, SALE, SALE_REVERSAL, ADJUSTMENT); stock always equals the ledger sum. Sales deduct stock automatically; edit/cancel reverse it exactly. Staff record received stock; owners remove stock or set counts. Low-stock alert to owners fires once per drop |
| 9 | **Dashboard** | One endpoint, with periods Today / 7 days / This month / Last month / Financial year, compared like-for-like with the previous period. Shows sales, money received (by method), expenses, net cash flow, dues with top debtors, customers, best sellers, low stock, and a trend chart (custom SVG, colour-blind-safe palette, table view). Sections are hidden by permission (staff don't see expenses or cash flow) |
| 10 | **Reports** (owners) | Business summary (sales, GST, cash flow, net GST, dues). Sales by day/month/customer/item, plus a GST summary by rate (CGST/SGST split). Payments by day/month/method/customer. Expenses by category/month/day/method. Dues ageing (not due, 1–30, 31–60, 61–90, 90+ days). Date presets on the Indian FY, CSV export (Excel-safe, formula-injection safe), print view |

### Main API endpoints (all under `/api/v1`)

- **Auth & organizations:**
  - Auth: `auth/signup|login|logout|refresh|me`
  - Business: `organizations` (create, current, update, switch)
  - Team: `organizations/current/members` (add, change role, remove)
  - Activity: `organizations/current/activity`
- **Customers:** `customers` (CRUD, archive/restore, facets)
- **Catalogue & sales:**
  - `products` (CRUD, archive/restore)
  - `sales` (list with filters, summary, create, get, replace, cancel)
  - Payments on a sale: `sales/{id}/payments`
- **Payments:** `payments` (list, summary, void)
- **Expenses:** `expenses` (CRUD, summary), `expense-categories`
- **Tasks:** `tasks` (CRUD, summary), `notifications` (list, unread-count, read, read-all)
- **Inventory:** `inventory` (list, summary), `inventory/{product_id}/adjust`,
  `inventory/{product_id}/transactions`
- **Dashboard:** `dashboard?period=...`
- **Reports:** `reports/summary|sales|payments|expenses|dues` (all with `format=csv`)

### Database tables

`users`, `organizations`, `organization_members`, `auth_sessions`, `activity_logs`, `customers`,
`products`, `sales`, `sale_items`, `payments`, `expense_categories`, `expenses`, `tasks`,
`notifications`, `inventory_transactions`. There are 9 Alembic migrations (0001–0009), with
indexes for every list, filter and report query (including a partial index for open dues).

---

## 5. Production hardening (Phase 11)

- **Security headers:**
  - API: strict CSP `default-src 'none'`, no-store caching, nosniff, DENY framing.
  - Web app: a CSP, a Permissions-Policy and the same framing/sniffing protections.
  - Nginx: HSTS.
- **Rate limits:**
  - Login: per IP + email, plus a per-account backstop.
  - Nginx `limit_req` on auth and on the API.
  - The real client IP comes only from Cloudflare's ranges, and X-Forwarded-For is overwritten.
- **Production config guard:** the API refuses to start with a weak secret, wildcard or http
  origins, or insecure cookies. API docs are off in production.
- **Regression tests:** every API route must require auth unless allow-listed (signup, login,
  refresh, logout, version).
- **Audits:** dependency audits in CI (`pip-audit`, `npm audit`).
- **Containers:** read-only filesystems, all capabilities dropped, non-root users, ports bound to
  127.0.0.1, rotated logs, memory limits.
- **Logging:** JSON access logs with request_id, status, duration, user_id and organization_id
  (no PII, bodies or query strings).
- **Backups:**
  - Verified `pg_dump` with off-site upload and a success ping.
  - Guarded restore.
  - Restore check in a throwaway container.
  - Daily cleanup job for expired sessions and old notifications.
- **Deployment:**
  - `docker-compose.prod.yml` and `scripts/deploy.sh` (back up → migrate → restart → health
    wait; also used for rollback).
  - CI pushes images to GHCR on `main`.
  - A manual GitHub "Deploy" workflow over SSH.
  - Full runbook in `docs/DEPLOYMENT.md` (server setup, cron, restore, monitoring).
- **Target hosting:** one VM (2 vCPU / 4 GB) running Nginx + 2 containers, managed PostgreSQL,
  and Cloudflare in front.

---

## 6. Quality status

- Backend: **217 tests** pass (pytest on a real PostgreSQL). Ruff and mypy (strict) are clean.
- Frontend: **98 unit/component tests** pass (Vitest). ESLint, Prettier, `tsc` and the production
  build are clean.
- E2E: **Playwright** smoke journey (signup → business → customer → sale → dashboard → reports →
  logout) passes on desktop and mobile.
- CI runs on every push: lint, types, tests, audits, migration round-trip, E2E against the Docker
  stack, then image build and push.

---

## 7. Known limitations / technical debt

- Phase 12 added PDF invoices/receipts, place of supply, CGST/SGST/UTGST/IGST and HSN on lines.
  Still missing: business logo, credit/debit notes, e-invoicing (IRN/QR, needed above ₹5 crore
  turnover), export invoices, and B2CL invoice-wise reporting.
- Phase 14 added suppliers, purchase bills (stock in, input GST, payables) and cost prices, so
  reports show gross profit over items sold with a known cost. Still missing: purchase returns /
  debit notes, landed costs (freight spread over items), FIFO or batch costing (weighted average
  only, in entry order), and importing GSTR-2B to match automatically.
- Inventory: single location only, no batches or expiry, negative stock allowed by design.
- The login rate limiter is **in process memory**, so keep 1 API worker until it moves to Redis.
- Phase 16 added a Postgres job queue and a worker (reminder emails, email retries, daily cleanup).
  The login/email rate limiters are still per process (keep one API process).
- Staff notifications are in-app only. Phase 17 sends invoices, receipts, statements and
  reminders to customers by WhatsApp (Cloud API, each business's own number) or email, one at
  a time; no bulk/scheduled sending, replies inbox, email bounce handling or Embedded Signup.
- Phase 13 added email confirmation, password reset/change and email invitations over SMTP.
  Still missing: changing your email address, bounce/complaint handling, 2-factor sign-in, and
  background (queued) sending. Signup reveals whether an email exists (accepted trade-off).
- Reports cap customer/item/dues groupings at 1,000 rows.
- Phase 18: Hindi and Marathi cover the main screens only (beta, needs native review); other
  screens, server messages, PDFs and customer messages are English. Installable as a PWA, but
  no offline mode. Light theme only (dark tokens exist).
- Phase 19: plans, limits, prepaid Razorpay billing and the admin console (see BILLING.md).
  No automatic renewal, refunds from the app, coupons or credit notes; prices are placeholders.

---

## 8. Candidate next phases (for discussion)

1. ~~Invoicing & GST compliance~~ (done in Phase 12).
2. **Account essentials:** password reset and email verification (transactional email provider),
   invite staff by email link.
3. **Background worker:** scheduled reminders, nightly cleanup, and an outbound message queue
   (Redis only if needed). Moves the rate limiter to shared state.
4. **WhatsApp / SMS notifications:** payment reminders to customers for dues, invoice sharing,
   owner alerts (low stock, overdue). Builds on the existing channel-agnostic notifications table.
5. ~~Purchases & suppliers~~ (done in Phase 14).
6. ~~Customer statements & collections~~ (done in Phase 15).
7. **Localisation:** Hindi/Marathi UI, mobile PWA (installable, offline-tolerant billing).
8. **Platform:** subscription plans and billing (Razorpay), super-admin console, usage limits.
9. **AI assistant (later):** natural-language questions over the business's own data, using the
   same authorized APIs (never direct DB access).

---

## 9. Local development (quick reference)

```bash
cp .env.example .env && docker compose up -d --build --wait   # http://localhost:3000, API :8000
# backend tests (from backend/, venv active, needs the compose Postgres):
ruff check . && mypy app tests && pytest
# frontend (from frontend/):
npm run lint && npm run typecheck && npm test && npm run build
npm run e2e          # Playwright against the running stack
```

Docs: `docs/ARCHITECTURE.md`, `API.md`, `DATABASE.md`, `SECURITY.md`, `DEVELOPMENT.md`,
`DEPLOYMENT.md`, `ROADMAP.md`.
