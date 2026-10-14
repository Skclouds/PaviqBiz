# Roadmap

Each phase is delivered, verified and approved before the next starts.

| Phase | Scope                                                                      | Status      |
| ----- | -------------------------------------------------------------------------- | ----------- |
| 1     | Foundation: monorepo, Next.js, FastAPI, PostgreSQL, Docker Compose, config, linting, tests, Alembic, health checks, docs | ✅ Done |
| 2     | Authentication: signup, login, logout, sessions, users, organizations, membership, onboarding, roles | ✅ Done |
| 3     | Customers: CRUD, search, filters, pagination, details, activity            | ✅ Done     |
| 4     | Sales: products/services, sale creation, line items, totals, payment status| ✅ Done     |
| 5     | Payments: record, partial payments, pending and overdue amounts            | ✅ Done     |
| 6     | Expenses: add, categories, list, summary                                    | ✅ Done     |
| 7     | Tasks: create, assign, due dates, priorities, status, reminders design     | ✅ Done     |
| 8     | Inventory: products, stock, adjustments, low-stock alerts                  | ✅ Done     |
| 9     | Dashboard: real metrics from all modules                                   | ✅ Done     |
| 10    | Reports: sales, payments, expenses, business summary                       | ✅ Done     |
| 11    | Production hardening: security review, indexes, E2E (Playwright), logging, backups, deployment, monitoring | ✅ Done |
| 12    | Invoicing & GST: PDF invoices and receipts, invoice numbering, place of supply, CGST/SGST/UTGST/IGST, HSN/SAC, GSTR-1 preparation | ✅ Done |
| 13    | Account management: email verification, password reset, staff invitations, transactional email | ✅ Done |
| 14    | Suppliers & purchases: supplier records, purchase bills, stock receipt, purchase GST, cost price, gross profit | ✅ Done |
| 15    | Customer statements & collections: statements, payment history, promise-to-pay, reminder preparation | ✅ Done |
| 16    | Reliable scheduled work: job queue, worker, scheduled reminders (in-app + email), email retries, cleanup | ✅ Done |
| 17    | WhatsApp & email to customers: WhatsApp Cloud API + email, consent/opt-out, approved templates, costs and limits, retries, delivery status | ✅ Done |
| 20    | AI business assistant: answers from permission-checked tools (Claude), sources with periods, proposed actions with confirmation, private conversations, plan feature + monthly limit, safe failure | ✅ Done (off until an API key is set) |
| 19    | Commercial SaaS: plans, limits and paid features enforced by the API, trials, prepaid Razorpay payments, renewals/upgrades, GST invoices, billing emails, platform admin console (separate roles, CLI-granted, audited), suspension | ✅ Done |
| 21    | Data import: customers and products from Excel/CSV with a checked preview (row-level errors, duplicate detection, Hindi/Marathi column names), one-transaction commit, opening stock via the stock ledger, history | ✅ Done |
| 18    | Languages & installable app: Hindi/Marathi for the main screens (account preference), Devanagari in PDFs, PWA (install, offline notice only) | ✅ Done (beta languages) |

Phases 1–21 are built. Phase 21 (import) was chosen from the competitor pain-point research:
switching from Excel or another app without retyping everything. Suggested next: full data
export (ZIP of CSVs), then customer opening balances as a proper ledger document. See
PROJECT_HANDOFF.md for launch preparation.

## Android app (mobile phases)

| Phase | Scope | Status |
| ----- | ----- | ------ |
| M1 | Foundation: `mobile/` Expo app, secure sign-in (bearer tokens via `/auth/mobile/*`), business switching, real dashboard, EN/HI/MR, EAS profiles, website `/download` page | ✅ Done (not yet built on EAS or published) |
| M2 | Daily selling: customers, product search, new sale (GST from the API via `/sales/preview`), payments, invoice/receipt PDFs | ✅ Done |
| M3 | Store operations: collections (promises, follow-ups, reminders), stock, expenses, tasks, purchases (bills via `/purchases/preview`) and supplier payments | ✅ Done |
| M4 | Business insight: reports (CSV share), notifications, assistant (when available and in plan) | ✅ Done |
| M5 | Hardening: offline banner, calendar dates, accessibility test, link safety, EAS versioning, release checklist ([ANDROID_RELEASE.md](ANDROID_RELEASE.md)) | ✅ Code done; release steps are PaviqLabs' (Play account, privacy policy, real-device QA, native-speaker review) |

See [MOBILE_APP.md](MOBILE_APP.md).

## End-to-end coverage (Playwright)

`frontend/e2e/smoke.spec.ts`, on desktop and phone viewports: sign up → create business → add
customer → bill a sale paid in cash → download its invoice PDF → dashboard and business summary
include it → log out →
protected pages redirect to login; no sideways scrolling on phones; security headers served.
Cross-tenant access ("user A never sees user B's data") is covered per module by
`backend/tests/test_tenant_isolation.py`.

Good next E2E additions: expenses, tasks and a staff user's restricted view.

## After launch (candidates, in rough order)

- Move the login limiter to Redis before running several API processes.
- Place of supply on sales (IGST vs CGST/SGST), HSN on sale lines, PDF invoices.
- Cost price → gross profit; purchase entries that feed stock.
- Then: AI assistant, WhatsApp, voice, automation, subscriptions.
