# API

REST + JSON. Base path **`/api/v1`**. Interactive docs at `/docs` (disabled when
`ENVIRONMENT=production`).

## Endpoints

| Path                     | Status    |
| ------------------------ | --------- |
| `GET /health`            | ✅ Phase 1 — liveness, no DB access |
| `GET /readiness`         | ✅ Phase 1 — 200 if DB reachable, else 503 |
| `GET /api/v1/`           | ✅ Phase 1 — API name/version/environment |
| `/api/v1/auth/*`         | ✅ Phase 2 — see below |
| `/api/v1/organizations/*`| ✅ Phase 2 — see below |
| `/api/v1/customers/*`    | ✅ Phase 3 — see below |
| `/api/v1/products/*`, `/api/v1/sales/*` | ✅ Phase 4 — see below |
| `/api/v1/payments/*`, `POST /api/v1/sales/{id}/payments` | ✅ Phase 5 — see below |
| `/api/v1/expenses/*`, `/api/v1/expense-categories/*` | ✅ Phase 6 — see below |
| `/api/v1/tasks/*`        | ✅ Phase 7 — see below |
| `/api/v1/inventory/*`    | ✅ Phase 8 — see below |
| `/api/v1/reports/*`      | ✅ Phase 10 — see below |
| `/api/v1/notifications/*` | ✅ Phase 7 — see below |

## Authentication & organizations (Phase 2)

Browser auth uses HTTP-only cookies set by the API; clients never handle tokens. The Android
app (Mobile M1) uses the endpoints below that return the same tokens in the body, then sends
`Authorization: Bearer <access token>`, which every endpoint accepts in place of the `pb_access`
cookie. See [MOBILE_APP.md](MOBILE_APP.md).

| Method & path | Needs | Purpose |
| --- | --- | --- |
| `POST /api/v1/auth/signup` | – | Create account `{full_name, email, password}`, sets cookies, `201` |
| `POST /api/v1/auth/login` | – | `{email, password}`, sets cookies. `401 INVALID_CREDENTIALS`, `429 TOO_MANY_REQUESTS` |
| `POST /api/v1/auth/refresh` | refresh cookie | Rotates the refresh token and issues a new access token. `401 SESSION_EXPIRED` also clears cookies |
| `POST /api/v1/auth/logout` | – | Revokes the session (including all rotated tokens), clears cookies |
| `POST /api/v1/auth/mobile/login` | – | App sign-in `{email, password}` → `{session, tokens}`; no cookies. Same rate limits and errors as login |
| `POST /api/v1/auth/mobile/refresh` | – | `{refresh_token}` → new `{session, tokens}`; reuse of an old token ends the session family. `401 SESSION_EXPIRED` |
| `POST /api/v1/auth/mobile/logout` | – | `{refresh_token?}` (+ optional Bearer): revokes the session family |
| `GET /api/v1/auth/me` | signed in | `{user, organization, memberships}`; `organization` is the active business with `role` and `permissions` |
| `POST /api/v1/auth/switch-organization` | signed in | `{organization_id}`; must be a member, else `404` |
| `GET /api/v1/organizations` | signed in | Businesses I belong to |
| `POST /api/v1/organizations` | signed in | Onboarding: create a business; caller becomes `OWNER` and it becomes active |
| `GET /api/v1/organizations/current` | `organization:view` | Active business |
| `PATCH /api/v1/organizations/current` | `organization:update` | Edit business (only sent fields change) |
| `GET /api/v1/organizations/current/members` | `members:view` | Team list |
| `POST /api/v1/organizations/current/members` | `members:manage` | `{email, role}`; adds an **existing** PaviqBiz user |
| `PATCH /api/v1/organizations/current/members/{id}` | `members:manage` | `{role}` |
| `DELETE /api/v1/organizations/current/members/{id}` | `members:manage` | Remove. The last owner can't be removed or demoted (`409 LAST_OWNER`) |
| `GET /api/v1/organizations/current/activity` | `activity:view` | Last 50 audit entries |

"Current" always means the business stored in the caller's **server-side session**; the client
never names the organization to act on. Role → permission mapping lives in
`backend/app/core/permissions.py` (OWNER: everything; STAFF: view business and team).

## Customers (Phase 3)

| Method & path | Needs | Purpose |
| --- | --- | --- |
| `GET /api/v1/customers` | `customers:view` | Paginated list. Query: `q` (name, email or any part of the phone number), `city` (case-insensitive), `status` = `active` (default) \| `archived` \| `all`, `sort` = `-created_at` (default) \| `created_at` \| `name` \| `-name`, `page`, `page_size` (max 100) |
| `GET /api/v1/customers/facets` | `customers:view` | `{cities, total_active, total_archived}` for filter dropdowns |
| `POST /api/v1/customers` | `customers:create` | Create. Only `name` is required |
| `GET /api/v1/customers/{id}` | `customers:view` | One customer (archived ones too) |
| `PATCH /api/v1/customers/{id}` | `customers:update` | Only sent fields change; `""` clears an optional field |
| `DELETE /api/v1/customers/{id}` | `customers:delete` | **Archives** (soft delete). History is kept |
| `POST /api/v1/customers/{id}/restore` | `customers:delete` | Un-archive |
| `GET /api/v1/customers/{id}/activity` | `customers:view` | That customer's audit trail, newest first, with `actor_name` |

Phone numbers are normalized on input (`98765 43210`, `+91-98765-43210` and `09876543210` are all
stored as `+919876543210`) and must be unique among a business's **active** customers:
`409 CUSTOMER_PHONE_EXISTS`, with `details.customer_id` pointing at the existing customer.
Other businesses may use the same number. Unknown ids and other businesses' ids both return
`404 CUSTOMER_NOT_FOUND`.

STAFF can view, add and edit customers; archiving and restoring are OWNER-only.

## Products & sales (Phase 4)

| Method & path | Needs | Purpose |
| --- | --- | --- |
| `GET /api/v1/products` | `products:view` | Paginated. `q` (name/SKU), `kind` = `PRODUCT`\|`SERVICE`, `status`, `sort` = `name` (default) \| `-name` \| `-created_at` \| `price` \| `-price` |
| `POST /api/v1/products` | `products:manage` | `{name, price, kind?, unit?="pcs", tax_rate?=0, sku?, hsn_code?, description?}` |
| `GET/PATCH /api/v1/products/{id}` | view / manage | PATCH: `null`/blank for name, kind, unit, price or tax_rate means "unchanged" |
| `DELETE /api/v1/products/{id}`, `POST …/restore` | `products:manage` | Archive / restore. SKU unique (case-insensitive) among active products: `409 PRODUCT_SKU_EXISTS` |
| `GET /api/v1/sales` | `sales:view` | Paginated. `q` (sale number like `S-0012`/`12`, or customer name), `customer_id`, `status` = `completed` (default) \| `cancelled` \| `all`, `payment` = `unpaid` \| `partial` \| `paid` \| `due`, `date_from`, `date_to`, `sort` = `-sale_date` (default) \| `sale_date` \| `-total` \| `total` |
| `GET /api/v1/sales/summary` | `sales:view` | `{count, total_sales, total_tax, amount_paid, outstanding}` over completed sales; optional `customer_id`, `date_from`, `date_to` |
| `POST /api/v1/sales` | `sales:create` | Create (body below) |
| `POST /api/v1/sales/preview` | `sales:create` | Same body as create → the lines, CGST/SGST/IGST split and totals the server **would** save. Saves nothing (no number, no stock). Used by the Android app before Save |
| `GET /api/v1/sales/{id}` | `sales:view` | Sale with lines |
| `PUT /api/v1/sales/{id}` | `sales:update` | Replace customer, dates, notes and **all** lines. `409 SALE_HAS_PAYMENTS` / `SALE_CANCELLED` |
| `POST /api/v1/sales/{id}/cancel` | `sales:cancel` | `{reason}`. Kept in records, excluded from totals |
| `GET /api/v1/sales/{id}/activity` | `sales:view` | Audit trail |

Sale body:

```json
{
  "customer_id": "…or null for a walk-in sale",
  "sale_date": "2026-10-08",          // optional, defaults to today in BUSINESS_TIMEZONE
  "due_date": "2026-10-31",           // optional, not before sale_date
  "notes": "…",
  "items": [
    { "product_id": "…", "quantity": "10", "discount": "100" },
    { "description": "Delivery", "quantity": "1", "unit_price": "50", "tax_rate": "0" }
  ]
}
```

- A line with `product_id` copies any missing `description`, `unit`, `unit_price`, `tax_rate` from the
  product; values on the line win. A line without one is a custom line (description + price required).
  Lines store a snapshot, so later product edits never change past sales.
- **Prices exclude GST.** Per line: `gross = qty × price`, `taxable = gross − discount`,
  `tax = taxable × rate%`, each rounded half-up to the paisa; sale totals are sums of the rounded lines.
- Money is returned as strings (`"1348.00"`), quantities as minimal strings (`"1.5"`).
- `payment_status` is `UNPAID` \| `PARTIAL` \| `PAID` from `amount_paid` vs `total` (payments arrive in Phase 5);
  `balance_due` is 0 for cancelled sales.
- Referencing a customer or product that doesn't exist **or belongs to another business** returns the
  same `422` field error (`customer_id` / `items.N.product_id`), revealing nothing.

STAFF can view products, and create, view and edit sales; managing products and cancelling sales are
OWNER-only.

## Payments (Phase 5)

| Method & path | Needs | Purpose |
| --- | --- | --- |
| `POST /api/v1/sales/{id}/payments` | `payments:create` | `{amount, method, payment_date?, reference?, notes?}` → the updated sale with its `payments` |
| `POST /api/v1/payments/{id}/void` | `payments:void` | `{reason}` → the updated sale. Voided payments are kept but no longer count |
| `GET /api/v1/payments` | `payments:view` | Paginated, newest first. `q` (customer, sale number or reference), `customer_id`, `method`, `date_from`, `date_to`, `include_voided` |
| `GET /api/v1/payments/summary` | `payments:view` | `{count, total, by_method: [{method, count, total}]}` over non-voided payments |

- `method`: `CASH` \| `UPI` \| `CARD` \| `BANK_TRANSFER` \| `CHEQUE` \| `OTHER`.
- Rules: amount > 0 and ≤ the sale's balance due (no overpayment / advances yet); `payment_date`
  defaults to today, can't be before the sale date or in the future; cancelled sales can't be paid
  (`409 SALE_CANCELLED`). Field errors come back as `422` on `amount` / `payment_date`.
- A sale's `amount_paid` is **recomputed** from its non-voided payments on every change, with the
  sale row locked (`SELECT … FOR UPDATE`) so concurrent payments can't overpay it.
- **Paid at the counter:** `POST /api/v1/sales` accepts `"payment": {"method": "CASH", "amount"?: "…", "reference"?: "…"}`
  (amount defaults to the full total). Sale and payment are saved in one transaction; a bad
  payment (`422` on `payment.amount`) saves nothing.
- **Overdue:** a completed sale with a `due_date` before today (business timezone) and a balance
  left. Sales have `is_overdue`; `GET /api/v1/sales?payment=overdue` lists them; the sales summary
  includes `overdue` and `overdue_count`.
- Payments are recorded in the sale's activity (`payment.recorded`, `payment.voided`).
- STAFF can record and view payments; voiding is OWNER-only.

## Expenses (Phase 6)

| Method & path | Needs | Purpose |
| --- | --- | --- |
| `GET /api/v1/expenses` | `expenses:create` | Paginated. `q` (paid to, notes, reference), `category_id`, `payment_method`, `date_from`, `date_to`, `sort` = `-expense_date` (default) \| `expense_date` \| `-amount` \| `amount` |
| `GET /api/v1/expenses/summary` | `expenses:create` | `{count, total, gst_total, by_category: [{category_id, name, count, total}], by_method}` (largest first); optional `category_id`, `date_from`, `date_to` |
| `POST /api/v1/expenses` | `expenses:create` | `{category_id, amount, expense_date?, gst_amount?=0, payment_method?=CASH, payee?, reference?, notes?}` |
| `GET /api/v1/expenses/{id}` | `expenses:create` | One expense |
| `PATCH /api/v1/expenses/{id}` | `expenses:manage` | Only sent fields change; `null` for required fields = unchanged |
| `DELETE /api/v1/expenses/{id}` | `expenses:manage` | Soft delete: excluded from lists and totals; recorded in the activity log |
| `GET /api/v1/expense-categories` | `expenses:create` | Active categories, A–Z (`include_archived=true` for all) |
| `POST /api/v1/expense-categories` | `expenses:manage` | `{name}`; unique (case-insensitive) among active: `409 CATEGORY_EXISTS` |
| `PATCH /api/v1/expense-categories/{id}` | `expenses:manage` | Rename |
| `DELETE …/{id}`, `POST …/{id}/restore` | `expenses:manage` | Archive / restore. Archived categories stay on past expenses but can't be chosen for new ones |

- `amount` is the total paid including GST; `gst_amount` (optional, ≤ amount) records the GST on the bill.
- `expense_date` defaults to today (business timezone) and can't be in the future.
- **Privacy:** expenses include salaries. STAFF can record expenses and see / summarise **only the
  ones they recorded** (enforced in the repository, so every query obeys it); OWNERs see all and
  can edit, delete and manage categories.
- New businesses get default categories (Rent, Salaries & wages, Electricity & utilities, …);
  migration 0006 backfilled them for existing businesses.

## Plans & billing (Phase 19)

| Method & path | Needs | Purpose |
| --- | --- | --- |
| `GET /api/v1/billing` | `billing:manage` (owners) | Plan, status, usage vs limits, plans on offer and a quote for each plan/cycle (amount, credit, starts now/after, or why not) |
| `GET /api/v1/billing/payments` | `billing:manage` | Billing history (paid and failed) |
| `POST /api/v1/billing/checkout` | `billing:manage` | `{plan_code, cycle}` → Razorpay order (amount set by the server) |
| `POST /api/v1/billing/payments/{id}/verify` | `billing:manage` | `{provider_payment_id, signature}` from Checkout; confirmed with Razorpay, then the period is granted. Idempotent. `402 PAYMENT_NOT_CONFIRMED` if it can't be confirmed |
| `POST /api/v1/billing/payments/{id}/failed` | `billing:manage` | Record a failed attempt (`{reason}`) |
| `GET /api/v1/billing/payments/{id}/invoice.pdf` | `billing:manage` | Tax invoice / receipt for a paid record |
| `POST /api/v1/webhooks/razorpay` | Razorpay signature | `payment.captured`, `order.paid`, `payment.failed` |

The session (`/auth/me`) carries `organization.subscription` (plan, status, features, dates),
`organization.suspended` / `suspension_reason`, and `platform_role` / `platform_permissions`.

## AI assistant (Phase 20)

| Method & path | Needs | Purpose |
| --- | --- | --- |
| `GET /api/v1/assistant/status` | `assistant:use` | Available or why not (`not_configured`, `not_in_plan`, `limit_reached`), questions used/limit, areas this role covers |
| `POST /api/v1/assistant/ask` | `assistant:use` + plan feature | `{question, conversation_id?}` → saved question and answer (with `sources` and proposed `actions`) |
| `GET /api/v1/assistant/conversations` | `assistant:use` | The person's own conversations |
| `GET /api/v1/assistant/conversations/{id}` | `assistant:use` | Messages with sources and actions (own conversations only) |
| `DELETE /api/v1/assistant/conversations/{id}` | `assistant:use` | Delete own conversation |
| `POST /api/v1/assistant/actions/{id}/confirm` | `assistant:use` + `tasks:use` | Runs the proposed action (idempotent) |
| `POST /api/v1/assistant/actions/{id}/cancel` | `assistant:use` | Dismiss a proposal |

Errors: `ASSISTANT_NOT_CONFIGURED` (503), `ASSISTANT_UNAVAILABLE` (503), `FEATURE_NOT_IN_PLAN` /
`PLAN_LIMIT_REACHED` (403), `TOO_MANY_REQUESTS` (429), `ACTION_CLOSED` / `ACTION_EXPIRED` (409).
See [ASSISTANT.md](ASSISTANT.md).

## Import (Phase 21)

Customers and products from Excel/CSV. Permission depends on the list: `customers:create` for
customers, `products:manage` for products. `{kind}` is `customers` or `products`. See
[IMPORT.md](IMPORT.md).

| Method & path | Needs | Purpose |
| --- | --- | --- |
| `GET /api/v1/imports/{kind}/template.csv` | per kind | Header-only CSV template (UTF-8 with BOM) |
| `POST /api/v1/imports/{kind}/preview` | per kind | `{filename, content_base64}` (≤ 2 MB, ≤ 2,000 rows): checks every row, returns ready / duplicate / error rows with reasons. Saves nothing to the business |
| `GET /api/v1/imports/{id}` | per kind | The preview again |
| `POST /api/v1/imports/{id}/commit` | per kind | Re-checks duplicates, adds the ready rows in one transaction; idempotent |
| `GET /api/v1/imports?kind=` | per kind | Last 20 imports |

Errors: `VALIDATION_ERROR` (422; unreadable file, too large, missing required column, with the
message in `details[0].message`), `IMPORT_NOT_FOUND` (404), `IMPORT_EXPIRED` (409, preview
older than an hour), `PERMISSION_DENIED` (403).

## Public website

| Method & path | Needs | Purpose |
| --- | --- | --- |
| `GET /api/v1/public/pricing` | nothing (public) | Plans from the same `plans` table billing enforces, plus trial/grace days, GST and payment mode, support email. While `PUBLISH_PRICING` is off, `published: false` and no plans, prices or terms |

## Platform admin (Phase 19)

PaviqLabs staff only (`platform_admins`, granted by `python -m app.cli platform-admin grant`).
Everyone else gets `404`. See [BILLING.md](BILLING.md).

| Method & path | Needs | Purpose |
| --- | --- | --- |
| `GET /api/v1/admin/overview` | `platform:businesses:view` | Counts and money received this month |
| `GET /api/v1/admin/businesses` | `platform:businesses:view` | `search`, `status` (TRIALING/ACTIVE/PAST_DUE/SUSPENDED), paginated |
| `GET /api/v1/admin/businesses/{id}` | `platform:businesses:view` | Business details, owners, subscription, usage, billing records |
| `POST /api/v1/admin/businesses/{id}/extend-trial` | `platform:subscriptions:manage` | `{days, note}` |
| `POST /api/v1/admin/businesses/{id}/payments` | `platform:subscriptions:manage` | `{plan_code, cycle, amount, reference?, note}`; amount 0 = complimentary |
| `POST /api/v1/admin/businesses/{id}/suspend` / `unsuspend` | `platform:businesses:suspend` | `{reason}` / `{note}` |
| `GET /api/v1/admin/plans`, `PATCH /api/v1/admin/plans/{id}` | view / `platform:plans:manage` | Prices, limits, features, availability; `note` required |
| `GET /api/v1/admin/audit` | `platform:audit:view` | Staff actions (optionally `organization_id`) |

## Language (Phase 18)

| Method & path | Needs | Purpose |
| --- | --- | --- |
| `PATCH /api/v1/auth/me/preferences` | signed in | `{locale: "en" \| "hi" \| "mr"}`: the person's app language; returns the session |

- `POST /api/v1/auth/signup` takes an optional `locale` (default `en`); `user.locale` is in every
  session response. Server messages stay English. See [LOCALISATION.md](LOCALISATION.md).

## Messaging (Phase 17)

See [MESSAGING.md](MESSAGING.md) for the rules (consent, templates, retries, costs) and WhatsApp set-up.

| Method & path | Needs | Purpose |
| --- | --- | --- |
| `GET / PATCH /api/v1/messaging/settings` | messaging:manage (owners) | WhatsApp connection (phone number ID, WABA ID, write-only `access_token` / `app_secret`, `""` removes), `whatsapp_enabled` (needs ID + token), template names per kind, language, `cost_per_message`, `monthly_limit`, `email_enabled`. Returns `webhook_url`, `verify_token`, template wording to approve; never the secrets |
| `POST /api/v1/messaging/settings/check` | messaging:manage | reads the number's details from WhatsApp; nothing is sent |
| `GET /api/v1/messaging/usage` | messages:view | this month by channel: queued/sent/delivered/read/failed, billable count, estimated WhatsApp cost, limit and remaining |
| `GET /api/v1/messages` | messages:view | log: `customer_id`, `sale_id`, `channel`, `status`, `kind`, paging |
| `POST /api/v1/messages/preview` | messages:send | `{customer_id, kind, sale_id?, payment_id?, date_from?, date_to?}`: per channel `{available, reason, to, estimated_cost}`, email subject/text, WhatsApp text, attachment name, monthly count |
| `POST /api/v1/messages` | messages:send | same + `channel`: queues it (409 `CANNOT_SEND` with the reason when consent, contact, settings or the monthly limit don't allow it) |
| `POST /api/v1/messages/{id}/retry` | messages:send | failed ones only |
| `GET / PATCH /api/v1/customers/{id}/messaging` | customers:view / customers:update | `whatsapp_consent` (true needs `whatsapp_consent_note`: how they agreed), `email_opt_out` |
| `GET / POST /api/v1/webhooks/whatsapp/{key}` | public, verified | Meta's subscription check (verify token) and signed status/reply events |

- `kind`: `INVOICE` (needs `sale_id` of that customer, not cancelled), `RECEIPT` (`payment_id`, not
  voided), `STATEMENT` (optional period, default this financial year), `REMINDER` (something owed).
- Message `status`: `QUEUED` → `SENT` → `DELIVERED` → `READ`, or `FAILED` (with `error_code`,
  `error_message`).
- A sent reminder adds a follow-up to the customer's collections log automatically.

## Collections (Phase 15)

`collections:view` / `collections:manage`: owners **and staff** (staff already see dues). Customers
from another business return 404 `CUSTOMER_NOT_FOUND`.

| Method & path | Needs | Purpose |
| --- | --- | --- |
| `GET /api/v1/collections` | view | worklist of customers who owe money: `view` all / overdue / due_today / promised / broken, `q` (name, phone), `sort` -overdue / -outstanding / -days_late / name; each row: outstanding, overdue, open invoices, days late (oldest overdue), last payment date, last follow-up, latest promise with outcome |
| `GET /api/v1/collections/summary` | view | customers owing, outstanding, overdue, promised (pending), promises due today (count, amount), missed promises |
| `GET /api/v1/customers/{id}/statement` | view | `date_from` (default 1 April of the FY), `date_to` (default today), max 3 years: opening balance, entries (sales = billed, payments = received) with running balance, totals, closing balance; open invoices and ageing as of today |
| `GET /api/v1/customers/{id}/statement.pdf` | view | same as a PDF; `download=true` to save |
| `GET /api/v1/customers/{id}/collections` | view | outstanding, overdue, days late, last payment, latest active promise, last 10 promises, last 20 follow-ups |
| `POST /api/v1/customers/{id}/promises` | manage | `{amount, promised_date, note?}`: amount ≤ what they owe, date today…+1 year; 409 `NOTHING_OWED`. Replaces a still-pending promise |
| `POST /api/v1/collections/promises/{id}/cancel` | manage | `{reason?}`; 409 `PROMISE_KEPT` for a kept one |
| `POST /api/v1/customers/{id}/followups` | manage | `{kind: WHATSAPP/CALL/SMS/EMAIL/VISIT/NOTE, note?}` |
| `GET /api/v1/customers/{id}/reminder` | manage | `tone=friendly/firm`: `{message, phone, whatsapp_number, outstanding, overdue}`. **Nothing is sent**: the app opens WhatsApp with the text, and the person marks it sent (a follow-up) |

- **Promise outcome** (never stored): `KEPT` once the customer's non-voided payments dated from the
  day it was made through the promised date cover the amount; `PENDING` until the date; `BROKEN`
  after it; `CANCELLED` when withdrawn or replaced.
- Walk-in sales (no customer) aren't in the worklist: there's nobody to chase.
- The worker alerts (in-app) whoever recorded a promise at 09:30 IST on its date if it isn't kept
  yet, and the day after it's missed (each once; missed ones older than a week are skipped).

## Suppliers & purchases (Phase 14)

Owners only: `suppliers:view` / `suppliers:manage` / `purchases:view` / `purchases:manage`. Staff get
403 on all of these, and every product response shows them `cost_price: null`.

| Method & path | Needs | Purpose |
| --- | --- | --- |
| `GET /api/v1/suppliers` | suppliers:view | `q` (name, phone, email, GSTIN), `status` active/archived/all, `owing=true`, `sort` name/-name/-created_at/-balance; each row has `balance_due` |
| `POST /api/v1/suppliers` | suppliers:manage | name required; phone normalised; GSTIN validated, unique among active suppliers (409 `SUPPLIER_GSTIN_EXISTS` with `details.supplier_id`) |
| `GET / PATCH / DELETE /api/v1/suppliers/{id}`, `POST …/restore` | view / manage | DELETE archives (bills are kept; archived suppliers can't be picked for new bills) |
| `GET /api/v1/suppliers/{id}/totals` | purchases:view | `{bills, purchased, paid, balance_due, overdue}` over completed bills |
| `GET /api/v1/suppliers/{id}/payments`, `…/activity` | purchases:view / suppliers:view | payment history (incl. voided), audit trail |
| `GET /api/v1/purchases` | purchases:view | `q` (P-number, bill no., supplier), `supplier_id`, `status`, `payment` unpaid/partial/paid/due/overdue, dates, `sort` |
| `GET /api/v1/purchases/summary` | purchases:view | totals over completed bills: count, total, tax, paid, `balance_due`, overdue |
| `POST /api/v1/purchases/preview` | purchases:manage (+ plan) | Same body as create → lines, CGST/SGST/IGST split and totals the server **would** save. Saves nothing: no number, no stock, no cost change. Used by the Android app |
| `POST /api/v1/purchases` | purchases:manage | records a bill: `supplier_id`, optional `bill_number` (supplier's), `bill_date` (default today, not future), `due_date`, `items[]` (`product_id?`, `description`, `quantity`, `unit_cost`, `discount`, `tax_rate?`, `hsn_code?`), optional `payment` `{method, amount?, reference?}` paid at entry |
| `GET /api/v1/purchases/{id}` | purchases:view | bill with lines (CGST/SGST/IGST split) and payments |
| `PUT /api/v1/purchases/{id}` | purchases:manage | replace while unpaid (409 `PURCHASE_HAS_PAYMENTS` / `PURCHASE_CANCELLED`) |
| `POST /api/v1/purchases/{id}/cancel` | purchases:manage | `{reason}`; takes the stock back out; not while payments exist |
| `POST /api/v1/purchases/{id}/payments` | purchases:manage | `{amount, payment_date?, method, reference?, notes?}`; not more than owed, not before the bill date, not in the future |
| `POST /api/v1/supplier-payments/{id}/void` | purchases:manage | `{reason}`; kept, stops counting |

- **Duplicates:** the same supplier bill number (case-insensitive) can't be recorded twice for one
  supplier while completed: 409 `PURCHASE_BILL_EXISTS` naming the existing P-number.
- **GST:** IGST when the supplier's state (GSTIN, else address) differs from the business's; else
  CGST + SGST, split per line like sales. Supplier GSTIN and state code are snapshotted on the bill.
- **Stock & cost:** product lines on stock-tracked products add a `PURCHASE` ledger entry (edit or
  cancel adds `PURCHASE_REVERSAL`). Each product's `cost_price` (4 decimals) becomes the weighted
  average over stock on hand (tracked) or the latest bill's unit cost (not tracked); cost is
  before GST for GST-registered businesses and includes GST otherwise. Owners can also set
  `cost_price` on a product directly. Typed-in lines (freight, packing) change neither.
- Sales now snapshot each line's `unit_cost` from the product's cost price when saved.

## Background work (Phase 16)

| Method & path | Needs | Purpose |
| --- | --- | --- |
| `GET /worker-health` | public (outside `/api`, like `/health`) | `{status: ok \| stale \| missing, last_seen_seconds_ago, jobs_due, jobs_dead}`; `503` unless a worker checked in within 2 minutes. Counts only. |

- Task reminders now also email the person (assignee, else creator) when the worker fires them, if
  their email is confirmed and they're still in the business. The in-app notification is unchanged.
- When an account email fails, its API message now says it will be retried automatically; the worker
  retries with backoff for about an hour (with a fresh link each time).

## Account management (Phase 13)

| Method & path | Needs | Purpose |
| --- | --- | --- |
| `POST /api/v1/auth/signup` | public | Now also emails a confirmation link; `message` says whether it was sent. `user.email_verified` is in every session payload. |
| `POST /api/v1/auth/verify-email` | public | `{token}` from the emailed link → confirms the email. |
| `POST /api/v1/auth/verify-email/resend` | signed in | New link (the previous one stops working). 3 per 15 minutes. `400 EMAIL_NOT_SENT` if the provider failed. |
| `POST /api/v1/auth/password/forgot` | public | `{email}` → `202`, **same reply whether or not the account exists**. 10 per 15 min per IP, 3 per hour per email. |
| `POST /api/v1/auth/password/reset` | public | `{token, password}` → sets the password, **signs the user out everywhere**, marks the email confirmed, emails a "password changed" notice. |
| `POST /api/v1/auth/password/change` | signed in | `{current_password, new_password}`; wrong current password = `422` on `current_password` (never 401). Keeps this browser signed in, signs out other devices, sends the notice. |
| `GET /api/v1/organizations/current/invitations` | `members:manage` | Invitations not accepted or revoked (`status` `PENDING` / `EXPIRED`, `email_status` `SENT` / `FAILED`). |
| `POST /api/v1/organizations/current/invitations` | `members:manage` + confirmed email | `{email, role}`. Inviting the same email again replaces the open invitation (new link, new role). `409 ALREADY_A_MEMBER`; `403 EMAIL_NOT_VERIFIED`. 30 per hour per business. |
| `POST /api/v1/organizations/current/invitations/{id}/resend` | `members:manage` | New link (old one stops working), also for expired invitations. |
| `DELETE /api/v1/organizations/current/invitations/{id}` | `members:manage` | Cancels it; the link stops working. |
| `POST /api/v1/invitations/preview` | public | `{token}` → business, inviter, email, role, `account_exists`. |
| `POST /api/v1/invitations/accept` | public (recognises a signed-in user) | `{token}` when signed in with the invited email; `{token, full_name, password}` to create the account (email confirmed by the link) and sign in. `409 ACCOUNT_EXISTS` (log in first), `409 ACCOUNT_DETAILS_REQUIRED`, `403 INVITATION_EMAIL_MISMATCH`. |

- **Links** are `APP_URL/verify-email#token=…`, `/reset-password#token=…`, `/invite#token=…`: the token is
  in the URL fragment, so it never reaches a server or proxy log; the app removes it from the address
  bar on arrival. Tokens are 256-bit, stored only as SHA-256, single-use (atomic claim) and expire
  (confirmation 48 h, reset 1 h, invitation 7 days). Errors: `400 LINK_INVALID` / `LINK_EXPIRED` /
  `LINK_USED`, with plain-language messages.
- Token endpoints take the token in a POST body, never in a query string.
- The old `POST /organizations/current/members` (add an existing account directly) still works; the
  app now uses invitations.

## Invoices & GST (Phase 12)

| Method & path | Needs | Purpose |
| --- | --- | --- |
| `GET /api/v1/sales/{id}/invoice.pdf` | `sales:view` | The invoice PDF, built from the saved sale. `?download=true` → attachment, otherwise inline (view/print). Cancelled sales are watermarked. |
| `GET /api/v1/payments/{id}/receipt.pdf` | `payments:view` | Receipt for one payment, numbered `<invoice no.>/<n>`; voided payments are watermarked. |

- PDFs are `Cache-Control: private, no-store` and scoped to the current business (404 otherwise).
- **Sale input** gains `place_of_supply` (GST state code, e.g. `"27"`; omitted = automatic) and
  per-line `hsn_code` (4/6/8 digits; omitted on a product line = the product's code).
- **Sale output** gains `invoice_number`, `invoice_title` (`"Tax Invoice"` when the business has a
  GSTIN, else `"Invoice"`), `place_of_supply`, `place_of_supply_label`, `supply_type`
  (`INTRA` \| `INTER`), `state_tax_name` (`SGST` \| `UTGST`), `cgst_total`, `sgst_total`,
  `igst_total`, `seller` and `buyer` (snapshots), `invoice_checks` (`[{code, message}]`:
  `SELLER_STATE_MISSING`, `SELLER_GSTIN_MISSING`, `HSN_MISSING`, `BUYER_DETAILS_REQUIRED`), and per
  line `hsn_code`, `cgst_amount`, `sgst_amount`, `igst_amount`.
- **Automatic place of supply**: a buyer's GSTIN state, else the buyer's recorded state, else the
  business's own state (IGST Act s.10(1)(ca) and s.12(2)). Inter-state when it differs from the
  business's state (from its GSTIN, else its address).
- **Tax split**: each line's GST (unchanged, rounded half-up to the paisa) is split: intra-state CGST
  = half rounded half-up, SGST/UTGST = the rest; inter-state all IGST. UTGST applies in Chandigarh,
  Dadra & Nagar Haveli and Daman & Diu, Lakshadweep, Andaman & Nicobar Islands and Ladakh.
- **Snapshots**: seller and buyer details are copied when a sale is created or edited; later edits
  to the business or customer don't change issued invoices. Bank details and terms on the PDF come
  from the current invoice settings.
- **Invoice numbers**: `invoice_prefix` (organization setting, default `S-`, up to 8 letters,
  digits, `-` or `/`, not ending in a digit) + the sale number padded to 4 digits, fixed at
  creation; unique per business, at most 16 characters (CGST Rule 46(b)). Sales search also matches
  the full invoice number.
- **Organization** gains `invoice_prefix`, `bank_details` (≤ 500), `invoice_terms` (≤ 1000)
  (owner-only, via `PATCH /organizations/current`).
- **Reports**: `GET /reports/sales` adds `group_by` = `gst_b2b` (B2B invoices × rate), `gst_b2c`
  (B2C by place of supply and rate), `gst_hsn` (HSN summary, B2B/B2C); `gst_rate` now shows the
  stored CGST / SGST-UTGST / IGST. Columns carry `summed` (false = not totalled). These are
  preparation aids for GSTR-1, labelled as such; nothing is filed.

## Reports (Phase 10)

All need `reports:view` (owners). Add `format=csv` to any of them for a CSV download (UTF-8 with
BOM, title/date rows, header, data, totals, notes; filename in `Content-Disposition`).

| Method & path | Params | Groupings |
| --- | --- | --- |
| `GET /api/v1/reports/summary` | `date_from`, `date_to` | — (sales, purchases, gross profit, cash flow, GST, dues/payables lines) |
| `GET /api/v1/reports/sales` | `date_from`, `date_to`, `group_by` | `day` (default), `month`, `customer`, `product`, `profit` (needs purchases:view), `gst_rate`, `gst_b2b`, `gst_b2c`, `gst_hsn` |
| `GET /api/v1/reports/purchases` | `date_from`, `date_to`, `group_by` (needs purchases:view) | `month` (default), `day`, `supplier`, `item`, `gst_rate` (input GST), `gst_bills` (bill × rate from registered suppliers, for GSTR-2B matching) |
| `GET /api/v1/reports/payables` | — (needs purchases:view) | what you owe per supplier as of today: not yet due, 1–30, 31–60, 61–90, 90+ days late |
| `GET /api/v1/reports/payments` | `date_from`, `date_to`, `group_by` | `day` (default), `month`, `method`, `customer` |
| `GET /api/v1/reports/expenses` | `date_from`, `date_to`, `group_by` | `category` (default), `month`, `day`, `method` |
| `GET /api/v1/reports/dues` | — | ageing per customer as of today: not yet due, 1–30, 31–60, 61–90, 90+ days late |

- Every report is the same shape: `{kind, title, date_from, date_to, group_by, columns:[{key, label,
  type}], rows, totals, notes}`. Column `type` is `text` \| `money` \| `number` \| `quantity` \|
  `date` \| `month` \| `percent`; money cells are `"1250.00"` strings.
- Ranges: `date_to` ≥ `date_from` (422 on `date_to`), at most 3 years (422 on `date_from`); day-by-day
  groupings at most 92 days (422 on `group_by`).
- Customer / item / dues groupings return at most 1,000 rows (largest first) with a note.
- The GST summary splits GST evenly into CGST/SGST (intra-state); inter-state is IGST.
- **Gross profit (Phase 14)** is only computed over sale lines whose cost was known when sold
  (`sale_items.unit_cost`): the summary shows the costed sales value, its share of all taxable
  sales, the cost and the profit (with margin); when no line had a cost the rows are omitted and a
  note explains why. Profit is before GST.
- With purchases, the summary's net cash flow also subtracts supplier payments, and net GST
  subtracts input GST from purchase bills (as well as from expenses).

## Dashboard (Phase 9)

`GET /api/v1/dashboard?period=today|week|month|last_month|year` (any member; default `month`).
Returns `period` (dates, comparison dates, `bucket` day/month), `sales`, `payments` (+ `by_method`),
`expenses` (+ top 5 categories), `cash_flow` (received − expenses), `dues` (all-time, + top 5
customers, walk-ins grouped), `customers`, `inventory`, `top_products` (top 5 by revenue before GST)
and `trend` (zero-filled points). Sections the caller can't see are `null`: staff get no `expenses`,
`cash_flow` or trend `expenses`. `year` = Indian financial year from 1 April, bucketed by month.
Comparisons are like-for-like (this month so far vs the same days last month).

## Inventory (Phase 8)

| Method & path | Needs | Purpose |
| --- | --- | --- |
| `GET /api/v1/inventory` | `inventory:view` | Active products with `track_stock`. `status` = `all` (default) \| `low` \| `out`; `q` (name/SKU); `sort` = `name` \| `stock` \| `-stock`; paginated (default 50) |
| `GET /api/v1/inventory/summary` | `inventory:view` | `{tracked, low_stock, out_of_stock}` |
| `POST /api/v1/inventory/{product_id}/adjust` | `add`: `inventory:receive` (staff + owner); `remove` / `set`: `inventory:adjust` (owner) | `{mode, quantity, reason?}` → `{product, transaction}`; `transaction` is `null` when a count already matched |
| `GET /api/v1/inventory/{product_id}/transactions` | `inventory:view` | The product's ledger, newest first (paginated, default 20) |

- Products gain `track_stock`, `stock_quantity`, `reorder_level`, `is_low_stock`, `is_out_of_stock`.
  `POST /products` also accepts `opening_stock`. Services can't track stock (422 on `track_stock`).
- Quantities have up to 3 decimals and are returned as strings without trailing zeros (`"12.5"`).
- Adjusting a product that doesn't track stock → `409 STOCK_NOT_TRACKED`.
- **Sales move stock automatically**: creating a sale takes tracked products out of stock, editing
  reverses the old lines and applies the new ones, cancelling reverses. Reversals read the ledger, so
  they are exact even if tracking was switched off in between. Selling beyond stock is allowed (stock
  goes negative and shows as out of stock): shops often sell before recording a delivery.
- **Low-stock alert**: when stock first drops to/below `reorder_level`, every OWNER gets a
  `LOW_STOCK` notification linking to `/inventory?status=low`. It fires again only after stock has
  gone back above the level.
- Product rows are locked (`FOR UPDATE`, in id order) while stock changes, so concurrent sales can't
  lose updates.

## Tasks & notifications (Phase 7)

| Method & path | Needs | Purpose |
| --- | --- | --- |
| `GET /api/v1/tasks` | `tasks:use` | Paginated (default 50). `status` = `open` (default) \| `done` \| `all`; `assignee` = `me` \| `unassigned` \| user id; `due` = `overdue` \| `today` \| `week` \| `none`; `priority`; `customer_id`; `q` (title); `sort` = `due_date` (default: soonest first, undated last) \| `-created_at` \| `priority` |
| `GET /api/v1/tasks/summary` | `tasks:use` | `{open, overdue, due_today, mine_open, mine_overdue, mine_due_today}` |
| `POST /api/v1/tasks` | `tasks:use` | `{title, description?, priority?=MEDIUM, status?=TODO, due_date?, assignee_id?, customer_id?, remind_at?}` |
| `GET /api/v1/tasks/{id}` | `tasks:use` | One task, with `is_overdue`, `can_edit`, `can_delete` for the caller |
| `PATCH /api/v1/tasks/{id}` | creator, assignee or `tasks:manage` | `null` clears description / due_date / assignee / customer / reminder; `null` title/status/priority = unchanged |
| `DELETE /api/v1/tasks/{id}` | creator or `tasks:manage` | Deletes (kept in the activity log) |
| `GET /api/v1/notifications` | any member | My notifications in the current business, newest first; `unread_only` |
| `GET /api/v1/notifications/unread-count` | any member | `{count}`. Also dispatches due task reminders (see below) |
| `POST /api/v1/notifications/{id}/read`, `POST /api/v1/notifications/read-all` | any member | Mark read |

- `priority`: `LOW` \| `MEDIUM` \| `HIGH`; `status`: `TODO` \| `IN_PROGRESS` \| `DONE` (`completed_at` set/cleared automatically).
- `assignee_id` must be a member of the business; `customer_id` must be one of its customers.
- `remind_at` must include a timezone and not be in the past (5-minute grace). Changing it re-arms the reminder.
- **Notifications** are created when a task is assigned to someone else (`TASK_ASSIGNED`) and when its
  reminder comes due (`TASK_REMINDER`, to the assignee, or the creator if unassigned). Each user only
  sees their own, for the current business.
- **Reminder delivery (V1, no worker):** any member's call to the notifications endpoints claims the
  business's due reminders with one atomic `UPDATE … WHERE reminded_at IS NULL … RETURNING`, so a
  reminder fires exactly once even under concurrent polls. The app's bell polls every minute.
  When a worker is added it calls the same `dispatch_due_reminders` on a schedule and can deliver
  the same notification rows by WhatsApp/email.
- Everyone in the business sees all tasks. STAFF edit tasks they created or are assigned, and delete
  tasks they created; OWNERs can change any task.

## Conventions

- `GET` read · `POST` create · `PATCH` partial update · `PUT` full replace · `DELETE` remove.
- Status codes: `200` OK · `201` created · `204` no content · `401` not authenticated ·
  `403` not allowed · `404` not found (also for other tenants' records) · `409` conflict ·
  `422` validation error · `500` unexpected · `503` dependency unavailable.
- JSON field names are `snake_case`. IDs are UUID strings. Timestamps are ISO-8601 UTC. Money is
  a decimal string (e.g. `"1250.00"`) to avoid float rounding.
- Never return internal fields (password hashes, tokens, other tenants' data).
- Every response carries an `X-Request-ID` header; include it when reporting a bug.

## Response envelopes

Single resource:

```json
{ "data": { "id": "…", "name": "Sharma Traders" }, "message": "Customer created successfully" }
```

List (paginated with `?page=1&page_size=20`, max page size 100):

```json
{
  "data": [],
  "pagination": { "page": 1, "page_size": 20, "total": 125, "total_pages": 7 }
}
```

Error — the same shape for every failure:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Some fields are invalid",
    "details": [{ "field": "phone", "message": "String should have at least 10 characters" }]
  }
}
```

`details` is optional. Python types live in `backend/app/schemas/common.py`; TypeScript types in
`frontend/types/api.ts`.

## Error codes

| Code                | HTTP | Meaning                                           |
| ------------------- | ---- | ------------------------------------------------- |
| `VALIDATION_ERROR`  | 422  | Request body/query failed validation (`details` lists fields) |
| `NOT_AUTHENTICATED` | 401  | Missing/expired session                           |
| `PERMISSION_DENIED` | 403  | Authenticated but role not allowed                |
| `NOT_FOUND`         | 404  | Unknown route or resource                         |
| `<RESOURCE>_NOT_FOUND` | 404 | e.g. `CUSTOMER_NOT_FOUND`                       |
| `CONFLICT`          | 409  | Duplicate or conflicting data                     |
| `INVALID_CREDENTIALS` | 401 | Wrong email or password (same message for both)   |
| `SESSION_EXPIRED`   | 401  | Refresh token missing, expired, revoked or reused |
| `ORGANIZATION_REQUIRED` | 403 | No active business; finish onboarding          |
| `ORGANIZATION_ACCESS_DENIED` | 403 | No longer a member of the active business |
| `ORIGIN_NOT_ALLOWED`| 403  | Cross-site request blocked (CSRF protection)      |
| `PLAN_LIMIT_REACHED` | 403 | The plan's team or monthly-sales limit is reached (Phase 19) |
| `FEATURE_NOT_IN_PLAN` | 403 | The plan doesn't include this feature (Phase 19) |
| `ORGANIZATION_SUSPENDED` | 403 | PaviqBiz has suspended this business (Phase 19) |
| `PAYMENT_NOT_CONFIRMED` | 402 | A plan payment couldn't be confirmed with Razorpay (Phase 19) |
| `REAUTH_REQUIRED` | 403 | Admin console: sign in again (Phase 19) |
| `TOO_MANY_REQUESTS` | 429  | Too many failed logins; wait and retry            |
| `EMAIL_ALREADY_REGISTERED`, `ALREADY_A_MEMBER`, `LAST_OWNER` | 409 | Business-rule conflicts |
| `USER_NOT_FOUND`, `MEMBER_NOT_FOUND`, `ORGANIZATION_NOT_FOUND` | 404 | Specific not-found cases |
| `METHOD_NOT_ALLOWED`| 405  | Wrong HTTP method                                 |
| `DATABASE_ERROR`    | 503  | Database problem; details only in server logs     |
| `INTERNAL_ERROR`    | 500  | Unexpected error; details only in server logs     |

Raising errors in services:

```python
from app.core.exceptions import NotFoundError
raise NotFoundError("Customer not found", code="CUSTOMER_NOT_FOUND")
```
