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
| 19    | Commercial SaaS: plans, limits and paid features enforced by the API, trials, prepaid Razorpay payments, renewals/upgrades, GST invoices, billing emails, platform admin console (separate roles, CLI-granted, audited), suspension | ✅ Done |
| 18    | Languages & installable app: Hindi/Marathi for the main screens (account preference), Devanagari in PDFs, PWA (install, offline notice only) | ✅ Done (beta languages) |

Next: AI assistant (20).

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
