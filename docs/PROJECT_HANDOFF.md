# PaviqBiz — Project Handoff (state after Phase 20)

> **How to use this file:** it is the single summary of what exists, what is left and how the
> project is built. Paste it into an assistant (or hand it to a new developer) before planning
> the next phase. Details live in the other files in `docs/`.

---

## Prompt (for an assistant planning the next phase)

You are helping me continue **PaviqBiz**, a multi-tenant SaaS for small Indian businesses
(shops, traders, service providers), built by **PaviqLabs**. Phases 1–20 are built and tested.
Please:

1. Treat this file as the source of truth. Don't propose rebuilding what exists.
2. **Keep the current stack.** No new infrastructure (Kubernetes, microservices, Kafka, Redis…)
   unless a feature truly needs it, and say why. Principle: *simple now, scalable later*.
3. Work **one phase at a time**: goal, files, data model + migration, API, screens, permissions,
   tests (backend, frontend, tenant isolation), how to verify, known limitations. Then stop.
4. Follow the conventions in section 4 (layering, envelopes, tenant isolation, money, permissions,
   plain customer-facing language, no fake features).

---

## 1. Product summary

PaviqBiz lets a small business owner and their staff run the day-to-day business in one web app
that works on desktop and phone (installable): customers, GST sales invoices, payments and dues,
collections, purchases and suppliers, stock, expenses, tasks, a live dashboard, accountant-ready
reports, and sending invoices/reminders to customers on WhatsApp or email. It is sold as a
subscription (free Starter plan, paid Growth/Pro plans) with a staff admin console for PaviqLabs.

India-first throughout: INR with lakh/crore grouping, Asia/Kolkata time, April–March financial
year, Indian phone numbers, GSTIN validation, CGST/SGST/UTGST/IGST, HSN/SAC, place of supply,
English/Hindi/Marathi.

**Who uses it**

| Person | What they can do |
| --- | --- |
| Business OWNER | Everything in their business, including team, reports, purchases, messaging setup, plan & billing |
| Business STAFF | Day-to-day work: customers, sales, payments, own expenses, tasks, receiving stock, collections, sending messages |
| PaviqLabs ADMIN / SUPPORT | Admin console only (businesses, plans, billing, suspension, audit). No access to any business's data |

---

## 2. What has been built (Phases 1–21)

| # | Phase | What it delivers |
| --- | --- | --- |
| 1 | Foundation | Monorepo, Docker Compose (Postgres + API + web), env config, JSON logs with request IDs, `/health` + `/readiness`, Alembic, CI, docs |
| 2 | Auth & businesses | Signup, login, logout, rotating refresh tokens with reuse detection, sessions, onboarding, several businesses per user with switching, team (add, change role, remove), business settings, activity feed, login rate limiting |
| 3 | Customers | CRUD, archive/restore, search and filters, +91 phone normalisation, GSTIN validation, customer page with sales and dues |
| 4 | Products & sales | Catalogue (price before GST, GST rate, unit, SKU, HSN). Sales with line items, discounts, per-line GST, numbering, walk-in or customer, due date, edit and cancel with reason, payment at the counter |
| 5 | Payments | Partial/full payments (cash, UPI, card, bank, cheque, other), void with reason, paid/partial/unpaid, outstanding and overdue |
| 6 | Expenses | Categories (defaults per business), input GST, payee, method. Staff see only their own |
| 7 | Tasks & notifications | Tasks with priority, status, due date, assignee, linked customer, reminders; in-app notification bell |
| 8 | Inventory | Append-only stock ledger (stock always equals the ledger), automatic deduction on sale, exact reversal on edit/cancel, received stock, adjustments, low-stock alerts |
| 9 | Dashboard | Periods Today/7 days/Month/Last month/FY compared like-for-like; sales, money received, expenses, cash flow, dues and top debtors, best sellers, low stock, accessible trend chart |
| 10 | Reports | Business summary, sales (day/month/customer/item, GST by rate), payments, expenses, dues ageing; FY presets, safe CSV export, print view |
| 11 | Production hardening | Security headers and CSP, rate limits, production config guard, route-security regression test, hardened containers, backups with restore check, deploy/rollback scripts, monitoring runbook, Playwright E2E |
| 12 | Invoicing & GST | PDF invoices and receipts (₹, Indian grouping, amount in words), invoice prefix and numbering, place of supply, CGST/SGST/UTGST vs IGST, HSN/SAC, bank details and terms, GSTR-1-oriented exports |
| 13 | Account management | Email verification, password reset/change, staff invitations by email link, transactional email (SMTP), email log |
| 14 | Suppliers & purchases | Suppliers, purchase bills (stock in, input GST, IGST/CGST split), supplier payments and payables, weighted-average cost price, gross profit in reports |
| 15 | Statements & collections | Customer statements (PDF), open invoices and ageing, promises to pay (kept/broken computed from payments), follow-up log, ready-to-send reminder text, daily promise alerts |
| 16 | Background worker | PostgreSQL job queue with retries and de-duplication, worker process, scheduled tasks (reminders, cleanup, alerts), heartbeat health check |
| 17 | WhatsApp & email to customers | Send invoices, receipts, statements and reminders via each business's own WhatsApp Business number (Meta Cloud API, approved templates, PDF attached) or email; consent and opt-out, cost estimates and monthly limits, retries, signed delivery webhooks, encrypted stored tokens |
| 18 | Languages & installable app | Hindi and Marathi for the main screens (saved per person), Devanagari printed correctly in PDFs (HarfBuzz shaping), installable PWA with an offline notice only |
| 19 | Commercial SaaS | Plans (Starter free / Growth / Pro), 14-day trial, prepaid Razorpay payments verified on the server plus a signed webhook, renewals, upgrade credit for unused days, grace period, lifecycle worker and billing emails, numbered billing invoices (GST tax invoice when PaviqLabs' GSTIN is set), member/monthly-sales/paid-feature limits enforced by the API, platform admin console separate from business roles (CLI-granted, audited), business suspension |
| 20 | AI business assistant | Ask questions in plain words; Claude answers only from 10 permission-checked tools over existing services (overview, sales/expense reports, collections, customer account, stock, tasks, reminder text, task proposals). Sources with periods, actions only after Confirm, private conversations, plan feature + monthly question limit, rate limit, safe failure. Off until an Anthropic API key is set |
| 21 | Data import | Customers and products from Excel (.xlsx) or CSV, chosen from the competitor pain-point research: switching without retyping everything. Template download, a guide to the columns, English/Hindi/Marathi column names, a preview where every row is checked by the same rules as the add forms (ready / duplicate / needs fixing, with reasons), duplicate detection against existing records and within the file, a same-file warning, one-transaction commit through the normal services (idempotent, preview expires in 1 hour), opening stock through the stock ledger, import history, daily cleanup. Customer opening balances are deliberately not imported (no invented invoices). See [IMPORT.md](IMPORT.md) |
| — | Landing page redesign | Public site rebuilt around the product's real strengths: hero with a labelled example screen, six-step product walkthrough, differentiators (problem → help → outcome), India section, trust & security in plain words, honest "Built by PaviqLabs" (no fake reviews or numbers), pricing read live from the billing plans table (plan cards always; prices and limits only once `PUBLISH_PRICING=true`), FAQ, SEO (metadata, robots, sitemap, structured data). Fully translated into Hindi and Marathi with a header language picker, and a circular billing animation (UPI, cash, GST invoice, part payment, WhatsApp reminder, stock) that respects reduced-motion settings |

Detailed references: [ROADMAP.md](ROADMAP.md), [API.md](API.md), [DATABASE.md](DATABASE.md),
[BILLING.md](BILLING.md), [MESSAGING.md](MESSAGING.md), [LOCALISATION.md](LOCALISATION.md),
[SECURITY.md](SECURITY.md), [DEPLOYMENT.md](DEPLOYMENT.md).

### Database

18 Alembic migrations (`0001`–`0018`). Main tables: `users`, `organizations`,
`organization_members`, `auth_sessions`, `account_tokens`, `activity_logs`, `customers`,
`products`, `sales`, `sale_items`, `payments`, `expense_categories`, `expenses`, `tasks`,
`notifications`, `inventory_transactions`, `suppliers`, `purchases`, `purchase_items`,
`supplier_payments`, `payment_promises`, `collection_followups`, `email_messages`, `jobs`,
`scheduled_runs`, `worker_heartbeats`, `messaging_settings`, `customer_messages`, `plans`,
`subscriptions`, `billing_payments`, `billing_invoice_counters`, `platform_admins`,
`platform_audit_logs`, `assistant_conversations`, `assistant_messages`, `assistant_actions`.

---

## 3. Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | Next.js 16.4 (App Router, `cacheComponents`, `output: standalone`), React 19.3, TypeScript strict, Tailwind CSS v4, shadcn/ui, react-hook-form + zod, sonner, lucide |
| Backend | Python 3.13, FastAPI 0.142, Pydantic 2, SQLAlchemy 2.1, Alembic, psycopg 3, Argon2, PyJWT, ReportLab + uharfbuzz (PDFs), httpx, cryptography (Fernet) |
| Database | PostgreSQL 17 (also the job queue) |
| Integrations | SMTP email, Meta WhatsApp Cloud API, Razorpay (Orders + Checkout + webhooks) |
| AI | Claude via the Anthropic Messages API (tool use), called with httpx; off unless `AI_PROVIDER=anthropic` |
| Testing | pytest on real PostgreSQL (savepoint per test), Vitest + Testing Library, Playwright |
| Quality | Ruff, mypy strict, ESLint, Prettier, pip-audit, npm audit |
| DevOps | Docker Compose (dev/prod), GitHub Actions, GHCR images, Nginx, Cloudflare |

Next.js notes: read `frontend/node_modules/next/dist/docs/` before writing Next code (this
version has breaking changes; `proxy.ts` replaces middleware; route params are Promises).

---

## 4. Conventions (must keep)

- **Layering:** route → schema → service → repository → model. Business rules in services.
- **Envelopes:** `{data, message}`, `{data, pagination}`, errors
  `{error: {code, message, details:[{field, message}]}}`.
- **Tenancy:** the active business comes from the server session, never from the client.
  `TenantRepository` scopes every query; other tenants' ids return 404. Every module adds cases to
  `tests/test_tenant_isolation.py`. Public routes must be allow-listed in
  `tests/test_route_security.py`.
- **Permissions:** business permissions in `app/core/permissions.py`; platform permissions in
  `app/core/platform.py` (separate on purpose). Plan features via
  `require_permission(..., feature=...)`.
- **Money:** `NUMERIC`, Decimal, sent as strings, ROUND_HALF_UP. Never floats.
- **Time:** UTC timestamps; business dates and periods in Asia/Kolkata; FY April–March.
- **Audit:** important actions in `activity_logs`; staff actions in `platform_audit_logs`, `assistant_conversations`, `assistant_messages`, `assistant_actions`.
  Never log passwords, tokens or secrets.
- **Copy:** plain English a shop owner understands, honest states, no fake features or data.
- **Frontend:** `features/<module>/`, services through `services/api-client.ts` only, i18n via
  `useT()` on translated screens.

---

## 5. Quality status (latest run, 13 Oct 2026)

- Backend: **503 tests** pass on real PostgreSQL; Ruff and mypy (strict) clean. `pip-audit`
  passed earlier; on this laptop it is now blocked by a Windows Application Control policy
  (an environment restriction, not a code issue). CI runs it on Linux.
- Frontend: **199 tests** pass; ESLint, Prettier and TypeScript clean; `npm audit` reports 0
  vulnerabilities; the production build succeeds.
- The Docker images (backend, worker, frontend) were rebuilt on 13 Oct; the stack starts
  healthy and migration 0018 is applied. The landing-page and logo changes made after that
  rebuild need one more frontend image rebuild.
- Checked live in the browser:
  - Phase 19 billing and the admin console
  - the assistant's "switched off" state
  - the landing page at phone and tablet widths
  - switching the landing page between English, Hindi and Marathi with the real picker
- **Not yet done:** the Playwright end-to-end suite hasn't been re-run against the rebuilt
  stack, and the AI assistant has only been tested with a scripted model (no live API key).
- **Git:** Phases 1–19 are in the first commit (`c2bdbe7`). Everything since (Phase 20, the
  landing page, the release-readiness fixes, the logo and contact details) is **not committed
  yet**. Nothing is pushed or deployed.

### 5.1 Recent updates (after Phase 20)

| Area | What changed |
| --- | --- |
| Landing page redesign | Rebuilt around the product's real strengths: a problem section ("Your business runs on more than invoices"), four differentiators (problem → how PaviqBiz helps → outcome), a six-step product walkthrough, a "Made for India, Made in India" section, Trust & Security in plain words, an honest "Built by PaviqLabs" section (no fake reviews, users or numbers), getting started, FAQ, and a final call to action. SEO: metadata, Open Graph, robots, sitemap and structured data. |
| Billing animation | A circular showcase in the hero, with six scenes on a ring animating in turn: UPI payment, cash at the counter, GST invoice, part payment, WhatsApp reminder and stock update. It plays continuously (no pause button, and hovering doesn't stop it); any scene can be picked and the cycle carries on from there. Visitors whose device asks for reduced motion still get a still version. Built in-house (SVG/CSS), with no animation library. |
| Pricing on the website | Plans come live from the same `plans` table that billing enforces (`GET /api/v1/public/pricing`). Starter, Growth and Pro cards with their included features are always shown. Prices, limits, trial and grace days appear only once `PUBLISH_PRICING=true`. |
| Website languages | The whole landing page (menu, every section, plan cards, FAQ, footer, animation captions) switches between English, हिन्दी and मराठी from a picker in the header. Text lives in `frontend/lib/i18n/messages/landing-{en,hi,mr}.ts`; a test checks every key exists in all three. |
| Logo and icons | PaviqLabs' logo artwork is now the PaviqBiz logo everywhere (website, sign-in pages, app sidebar, admin console). Transparent versions are in `frontend/public/brand/` (full logo, a white-text version for the navy sidebar, and the mark). The favicon and phone home-screen icons are made from the mark. |
| Contact details | Phone **+91-9405980596** and the **PaviqLabs LinkedIn page** (linkedin.com/company/paviqlabs) appear in the footer, Trust & Security, "Built by PaviqLabs" and the FAQ, set in `frontend/lib/config.ts`. They are also in the page's structured data. The support email is added once `BILLING_SUPPORT_EMAIL` is set. |
| Android app (Mobile M1) | New `mobile/` Expo SDK 57 / React Native app on the same API and database. Sign-in uses the new `/api/v1/auth/mobile/*` endpoints (same sessions, rotation and reuse detection; tokens in the body) and `Authorization: Bearer`. The refresh token is kept in Android Keystore-backed SecureStore. Screens: sign-in, real dashboard, business switching, account and sign-out, in English, Hindi and Marathi. EAS profiles are ready for a preview APK and a production AAB, but no build has been run yet. Website: `/download` page, "Get the app" links in the header and footer, and a landing band. These are honest until `NEXT_PUBLIC_ANDROID_APP_URL` is set ("coming soon", with the web app as the fallback), and a QR code appears only for real HTTPS destinations. See [MOBILE_APP.md](MOBILE_APP.md). |
| Android app (Mobile M2) | Daily selling in the app: customers (search, add, balance, their sales), new sale with products or typed-in items, payment at the counter (none, full or part), sale page, recording later payments, and invoice and receipt PDFs (open in the phone's PDF viewer or share). GST and totals come only from the server through the new `POST /api/v1/sales/preview`, which runs the same code as saving and saves nothing. Downloaded PDFs are wiped on sign-out. See [MOBILE_APP.md](MOBILE_APP.md). |
| Android app (Mobile M3) | Store operations in the app under a new **More** tab. **Collections:** worklist, customer dues, promises, follow-ups, a reminder the person sends themselves through WhatsApp or share, and the statement PDF. **Stock:** low/out filters and stock updates with history. **Expenses:** this month's list and total, add an expense. **Tasks:** list, create and mark done. **Purchases:** bills, pay supplier, and record a bill priced by the new `POST /api/v1/purchases/preview`. Every module follows the role's permissions and the plan (the server's plan message is shown). See [MOBILE_APP.md](MOBILE_APP.md). |
| Android app (Mobile M4–M5) | **M4:** reports under More (CSV share), notifications with an unread count on Home (only in-app links are followed), and the assistant (it explains when it's off or over the limit, shows sources, and acts only on Confirm). **M5:** offline banner (requests pause and resume), calendar date picker, crash screen in the account's language, an accessibility test over the main screens, `//` paths rejected, EAS-managed version codes, and [ANDROID_RELEASE.md](ANDROID_RELEASE.md) (release steps, Data safety answers, manual phone test plan). The app code is complete for a first internal build; nothing has been built on EAS or published. |
| Release readiness | The stale `paviqbiz/` folder (a Phase 3 snapshot with no unique work) was moved out of the repo. `.env.production.example` now covers payments, Razorpay, seller details, `PUBLISH_PRICING` and the AI settings, all safely off. The frontend image and CI can pass `NEXT_PUBLIC_SITE_URL`. Nginx gives the assistant 180s, and the backend stops starting new AI calls after 100s (tested). |

---

## 6. What is still to be done

Phases 1–21 are built. What's left is getting ready to launch, then improving the
product with real customers.

### 6.1 Launch checklist (in order)

| # | Task | Who | Why it matters |
| --- | --- | --- | --- |
| 1 | Commit everything since `c2bdbe7` (Phase 20, landing page, logo, contact details, release fixes). The stale `paviqbiz/` folder is already moved out | Dev | None of this work is saved in git yet |
| 2 | Rebuild the frontend image once more, then run the Playwright E2E suite against the stack | Dev | The landing-page and logo changes came after the 13 Oct rebuild; E2E hasn't run since Phase 18 |
| 3 | Decide plan prices and limits (members, sales/month, assistant questions), then set `PUBLISH_PRICING=true` | PaviqLabs | Current values are placeholders and are hidden from visitors |
| 4 | Write Privacy Policy, Terms of Service and billing/refund terms; add the pages and footer links (none exist yet) | PaviqLabs + legal | Needed to take payments; must say WhatsApp goes via Meta and assistant questions via Anthropic |
| 5 | Business details: `BILLING_SELLER_NAME/ADDRESS/GSTIN/STATE`, optional `BILLING_SUPPORT_EMAIL`, `NEXT_PUBLIC_SITE_URL`. Phone (+91-9405980596) and LinkedIn are set in `frontend/lib/config.ts`; the logo lives in `frontend/public/brand/` | PaviqLabs | Invoices, support contact, canonical URL and sitemap |
| 6 | Razorpay: KYC, live keys, webhook (`/api/v1/webhooks/razorpay`) | PaviqLabs | Online payment for paid plans |
| 7 | Anthropic API key, `AI_PROVIDER=anthropic`; review real answers with 3–5 businesses | PaviqLabs + Dev | The assistant is off until then; wording needs real-world review |
| 8 | Production server: domain, HTTPS, SMTP, backups with a restore test, monitoring (`DEPLOYMENT.md`) | Dev | Live service |
| 9 | Grant the first platform admin from the CLI | PaviqLabs | Admin console access |
| 10 | Native-speaker review of the Hindi and Marathi text (app and the fully translated website) | PaviqLabs | Translations were written by the development team |
| 11 | Android app: confirm the package ID `com.paviqlabs.paviqbiz`; create the Expo account and run `eas build --profile preview`, then test on real phones | PaviqLabs + Dev | No APK has been built yet; the package ID can't change after the first Play upload |
| 12 | Google Play: developer account, store listing, privacy policy URL, Data safety form, signed AAB (`--profile production`), then set `NEXT_PUBLIC_ANDROID_APP_URL`. Follow [ANDROID_RELEASE.md](ANDROID_RELEASE.md) | PaviqLabs | Until then the website correctly says "coming soon" |
| 14 | Decide the account and data deletion process (none exists yet) and state it in the privacy policy and the Play Data safety form; consider building in-app deletion with GST record-keeping in mind | PaviqLabs + legal | Play asks about deletion; legal retention rules apply to invoices |
| 13 | App Links: set `APP_LINKS_HOST`, publish `/.well-known/assetlinks.json` with the **real** SHA-256 fingerprints (template in `docs/templates/`), and verify on a device | Dev | Links open the app only after verification |

### 6.2 Known limitations

- **Billing:** prepaid only (no UPI AutoPay or card mandates); refunds are done in the Razorpay
  dashboard; no coupons or credit notes.
- **GST:** no business logo on invoices, no credit/debit notes, no e-invoicing (IRN/QR), no export
  invoices, no B2CL invoice-wise reporting. PaviqBiz does not file returns.
- **Purchases:** no purchase returns, landed costs, FIFO/batch costing or GSTR-2B matching.
- **Inventory:** single location, no batches or expiry dates; negative stock is allowed by design.
- **Messaging:** one message at a time; no bulk or scheduled sends, replies inbox, email bounce
  handling, or WhatsApp Embedded Signup.
- **AI assistant:**
  - answers aren't streamed (the person waits for the full answer)
  - creating a task is the only action it can propose
  - report tools show at most 15 rows
  - tested only with a scripted model
- **Accounts:** no email change, no two-factor sign-in, no data export for businesses.
- **Scale:** login, email and assistant rate limiters live in process memory, so run one API
  process until they move to shared state.
- **Languages / app:** Hindi and Marathi cover the main screens only; no offline mode, no dark
  theme. No customer/product import from Excel.
- **Reports:** groupings cap at 1,000 rows.

### 6.3 Suggested improvements (recommended order)

Pick these after launch, guided by what early customers actually ask for.

**Most valuable first (adoption and retention)**

1. ~~Import from Excel/CSV~~: customers and products done in Phase 21. Still to do:
   **customer opening balances**, as a proper "opening balance" ledger document (not a fake sale),
   and supplier import.
2. **Credit notes and sales returns** (with stock back in). Shops need this every week, and it's
   how GST corrections are made.
3. **Business logo and invoice templates** on PDFs: a visible, frequently requested touch.
4. **Bulk payment reminders**: pick overdue customers and send reminders by WhatsApp or email in
   one go, still respecting consent and the monthly limit. Builds on Phases 15 and 17.
5. **Daily summary for owners** (an evening email or WhatsApp: sales, money received, dues,
   promises due tomorrow), using the existing worker.

**Trust and safety**

6. **Two-factor sign-in** (authenticator app) for owners and platform admins.
7. **Data export** (all records as CSV/ZIP) so owners can always take their data with them. This
   backs up the trust promise on the website. **Recommended as the next phase:** it's the
   companion to Phase 21's import and answers the "can I leave with my data?" worry from the
   competitor research. Exports must cover only the active business, never credentials, tokens,
   provider secrets or platform-admin data.
8. **Shared rate limiting** (PostgreSQL or Redis) so the API can run several processes.

**Commercial**

9. **UPI AutoPay / card mandates** as an *opt-in* renewal, keeping today's prepaid default.
10. **Usage and revenue view** in the admin console: trials converting, renewals due, assistant
    usage and cost per business.
11. **Referral or partner programme** for accountants who bring several businesses.

**Product depth**

12. **Accountant role** (read-only reports and GST exports) and a manager role between owner and
    staff.
13. **E-invoicing (IRN/QR) and e-way bills** for businesses above the turnover limit, through a
    GST Suvidha Provider.
14. **Multi-location stock and batches/expiry** for pharmacies and distributors.
15. **Offline billing** at the counter (a separate, carefully tested project).
16. **Assistant next steps:**
    - streaming answers
    - more confirmable actions (record a promise to pay, log a follow-up)
    - a daily briefing written from the same tools
    - per-business usage and cost tracking

**Engineering hygiene**

17. Add a staging environment that mirrors production. Run the E2E suite in CI on every deploy.
18. Error tracking (e.g. Sentry) and uptime monitoring, with alerts to PaviqLabs.
19. Privacy-friendly measurement of the website funnel: hero CTA → sign-up → first invoice → first
    payment recorded.

---

## 7. Local development (quick reference)

```bash
cp .env.example .env && docker compose up -d --build --wait   # web :3000, API :8000, Mailpit :8025
# backend (from backend/, venv active, needs the compose Postgres):
ruff check . && mypy app tests && pytest
# frontend (from frontend/):
npm run lint && npm run typecheck && npm test && npm run build
npm run e2e                                                     # Playwright against the stack
# give your local account admin console access (after confirming its email in Mailpit):
docker compose exec backend python -m app.cli platform-admin grant you@example.com --role ADMIN
```
