# PaviqBiz

Business management SaaS for small Indian businesses (kirana and retail shops, traders,
wholesalers, service providers). Sales and GST invoices, payments and dues, collections,
purchases, stock, expenses, tasks, reports and customer messaging in one simple app that works on
a computer or a phone. Built by **PaviqLabs**.

> **Status:** 21 phases are built and tested (503 backend, 199 web and 76 Android-app tests
> passing), plus a redesigned, fully translated landing page with the PaviqBiz logo. The AI
> assistant is off until an API key is set, and plan prices are hidden until approved. Next:
> launch preparation. See [What's done and what's next](#whats-done-and-whats-next) and
> [docs/PROJECT_HANDOFF.md](docs/PROJECT_HANDOFF.md).

## What PaviqBiz does

| Area | What a business can do |
| --- | --- |
| Sales & GST | Create GST invoices (CGST/SGST/UTGST or IGST by place of supply, HSN/SAC), print or share PDFs, take payment at the counter |
| Money in | Record full or part payments by cash, UPI, card, bank or cheque; see who owes what and how overdue |
| Collections | Customer statements, promises to pay, follow-up notes, ready-to-send reminders |
| Customer messages | Send invoices, receipts, statements and reminders on WhatsApp (the business's own number) or email, with consent and cost limits |
| Purchases & stock | Supplier bills, input GST, payables, cost prices; stock that moves with every sale and purchase; low-stock alerts |
| Expenses & tasks | Expenses by category (staff see only their own); tasks with reminders for the team |
| Dashboard & reports | Today / month / financial-year view; sales, GST, payments, expenses, dues ageing, gross profit; CSV for the accountant |
| Team | Owner and staff roles, invitations by email, several businesses under one login |
| Languages & phone | English, हिन्दी and मराठी; installable on a phone's home screen |
| Plans | Free Starter plan, paid Growth/Pro plans, prepaid with UPI/card through Razorpay, GST invoices |

## What makes PaviqBiz different

These are design choices built into the product (see the docs for how each works):

1. **Built for how Indian small businesses work.** The defaults are Indian: INR with
   lakh/crore grouping, April–March financial year, Asia/Kolkata dates, +91 numbers, GSTIN
   checks, and CGST/SGST/UTGST vs IGST worked out from the place of supply. Hindi and Marathi
   names print correctly on invoices.
2. **Getting paid is part of the product.** Dues, ageing, statements, promises to pay and
   follow-ups all come from the real sales and payments, so the numbers always match. Reminders
   then go out on WhatsApp from the business's own number.
3. **Your WhatsApp, your customers' consent.** Messages go from the business's own WhatsApp
   Business number using approved templates. Each customer's consent and opt-out is recorded,
   and the business sets the cost and monthly limits itself.
4. **Numbers you can trust.** Money is handled as exact decimals and the server always does the
   final calculation. Stock is an append-only ledger, so it always adds up. Nothing important
   is deleted: payments are voided with a reason and records are archived.
5. **Simple for the shop, honest in the details.** The wording is plain, and limits explain
   what to do next. There are no fake features or made-up data.
6. **Privacy and safety by design.**
   - Each business's data is strictly separated, with tests for every module.
   - Every action checks the person's role.
   - Important actions are audited.
   - PaviqLabs staff can manage plans and billing but cannot see a business's customers, sales
     or money.
7. **Fair pricing.**
   - The Starter plan is free, with no card needed.
   - Paid plans are prepaid by UPI or card and never renew or charge automatically.
   - Upgrading credits the unused days of the current plan.
   - When a plan ends, nothing is deleted: the business moves to Starter.
8. **Light to run.** One API, one web app, one PostgreSQL database (which also runs the job
   queue). It runs on a single small server, so the service stays affordable.

9. **An assistant that helps instead of guessing.** Ask "How much is pending from customers?" and
   it answers from your own records through the same permission checks, says which period each
   figure covers, and never changes anything until you confirm. (Off until PaviqLabs adds an AI
   API key.)

## Tech stack

| Layer | Technology | Used for |
| --- | --- | --- |
| Frontend | **Next.js 16** (App Router), **React 19**, **TypeScript** (strict) | Web app and installable PWA |
| Android app | **Expo SDK 57**, **React Native 0.86**, Expo Router, TanStack Query, expo-secure-store | Native Android client of the same API (Mobile M1) |
| UI | **Tailwind CSS 4**, **shadcn/ui** (Radix UI), lucide icons, sonner toasts | Design system, accessible components |
| Forms & i18n | react-hook-form + **zod**; built-in dictionaries (English, Hindi, Marathi) | Validation, translations |
| Backend | **Python 3.13**, **FastAPI**, **Pydantic 2** | REST API, request validation |
| Data access | **SQLAlchemy 2**, **Alembic**, psycopg 3 | ORM, migrations (17 so far) |
| Database | **PostgreSQL 17** | All business data, and the background job queue |
| Background work | Built-in worker on the PostgreSQL queue | Reminders, emails, retries, plan lifecycle, cleanup |
| Documents | ReportLab + HarfBuzz (uharfbuzz), DejaVu / Lohit Devanagari fonts | GST invoices, receipts, statements (with Hindi/Marathi text) |
| Security | Argon2id passwords, JWT in HTTP-only cookies with rotating refresh tokens, Fernet encryption for stored provider secrets, CSP and security headers | Authentication and data protection |
| Integrations | **Razorpay** (Orders, Checkout, webhooks), **Meta WhatsApp Cloud API**, SMTP email (any provider; Mailpit locally) | Payments, customer messages, account emails |
| AI | **Claude** (Anthropic Messages API with tool use), over httpx | The business assistant, using only permission-checked PaviqBiz tools |
| Testing | pytest on real PostgreSQL, Vitest + Testing Library, Jest + React Native Testing Library, Playwright (desktop and mobile) | Backend, web, Android app and end-to-end tests |
| Code quality | Ruff, mypy (strict), ESLint, Prettier, pip-audit, npm audit | Lint, types, formatting, dependency checks |
| DevOps | **Docker** and Docker Compose, **GitHub Actions**, GHCR images, **Nginx**, Cloudflare | Local stack, CI/CD, production hosting |

One monolithic API, two clients (web and Android), one database. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## What's done and what's next

**Built (Phases 1–21):**
- **Foundation and accounts:**
  - sign-in, businesses and team roles
  - email confirmation and invitations
  - production hardening
- **Selling:**
  - customers, products, GST sales invoices (PDF)
  - payments and dues, collections with statements and promises to pay
- **Buying and stock:** suppliers, purchase bills, inventory with low-stock alerts.
- **Running the business:** expenses, tasks with reminders, dashboard, reports and CSV export.
- **Staying in touch:** WhatsApp and email to customers (with consent), a background worker for
  reminders.
- **Reach:** Hindi and Marathi on the main screens, installable on phones.
- **Commercial:**
  - free and paid plans with prepaid Razorpay payments and GST invoices
  - plan limits enforced by the server
  - a separate, audited admin console for PaviqLabs staff
- **AI business assistant:** answers from your own records through permission-checked tools,
  with sources and periods, and actions only after you confirm.
- **Public website:**
  - a landing page built on real product behaviour, with no fake reviews or figures
  - pricing read live from the billing plans
- **Import from Excel (Phase 21):** bring customers and products from Excel, Google Sheets or
  another billing app. Every row is checked first (with the reason for any problem), duplicates
  are skipped, and everything is added in one go only after you confirm. Opening stock goes into
  the stock history. Old customer balances are deliberately not imported, so dues always come
  from real sales and payments. See [docs/IMPORT.md](docs/IMPORT.md).

**Recently added (after Phase 20):**
- **Billing animation:** a circular showcase in the hero cycling through six scenes (UPI payment,
  cash, GST invoice, part payment, WhatsApp reminder, stock update). It plays continuously, visitors
  can pick a scene, and it stays still for anyone who has turned on reduced motion.
- **Plan cards on the website:** Starter, Growth and Pro with what each includes. Prices appear
  once they're approved (`PUBLISH_PRICING=true`).
- **Website in English, हिन्दी and मराठी:** one picker in the header changes every part of the
  landing page.
- **New logo:** PaviqLabs' artwork on the website, the app and the phone icons.
- **Contact:** phone +91-9405980596 and the
  [PaviqLabs LinkedIn page](https://www.linkedin.com/company/paviqlabs/) on the website.
- **Release-readiness fixes:** a complete production env example, a site-URL build setting,
  assistant timeouts, and the stale snapshot folder moved out of the repo.

**Before launch:**
1. Commit the latest work, rebuild the frontend image and run the end-to-end tests.
2. Approve prices.
3. Add the legal pages.
4. Set up Razorpay, the Anthropic key and the production server.

The full checklist is in [PROJECT_HANDOFF.md §6.1](docs/PROJECT_HANDOFF.md).

**Suggested next improvements:**
1. Data export (all of a business's records as a ZIP of CSVs).
2. Customer opening balances as a proper ledger document.
3. Credit notes and returns.
4. Logo on invoices.
5. Bulk payment reminders.
6. A daily owner summary.
7. Two-factor sign-in.
8. Opt-in UPI AutoPay.

The full prioritised list is in [PROJECT_HANDOFF.md §6.3](docs/PROJECT_HANDOFF.md).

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
├── mobile/            Android app (Expo + React Native; src/app routes, src/lib API/auth)
├── infra/             nginx/, docker/, deployment/
├── docs/              Architecture, database, API, development, deployment, security, roadmap
├── scripts/           Developer helper scripts
├── .github/workflows/ CI pipeline
├── docker-compose.yml Local stack: postgres, backend, worker, frontend, mailpit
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
- [PROJECT_HANDOFF.md](docs/PROJECT_HANDOFF.md) — what's built, what's next, conventions
- [BILLING.md](docs/BILLING.md) — plans, payments, limits and the admin console
- [MESSAGING.md](docs/MESSAGING.md) — WhatsApp and email to customers
- [LOCALISATION.md](docs/LOCALISATION.md) — languages and the installable app
- [ASSISTANT.md](docs/ASSISTANT.md) — the AI business assistant
- [IMPORT.md](docs/IMPORT.md) — importing customers and products from Excel/CSV
- [MOBILE_APP.md](docs/MOBILE_APP.md) — the Android app, mobile sign-in, builds, App Links and the /download page
- [ANDROID_RELEASE.md](docs/ANDROID_RELEASE.md) — Android release checklist, Data safety answers, phone test plan
