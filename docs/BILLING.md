# Plans, billing and the admin console (Phase 19)

What a business pays PaviqLabs for PaviqBiz, and how PaviqLabs staff look after it. (Not to be
confused with sales and payments, which are a business's dealings with its own customers.)

## Plans

Plans live in the `plans` table, seeded by migration `0017`. Prices are what the business pays
(GST included) and can be changed by a platform ADMIN in the admin console; a change applies to
payments made from then on.

| Plan | Price (launch values) | Team members | Sales a month | Paid features |
| --- | --- | --- | --- | --- |
| Starter | Free | 2 | 50 | — |
| Growth | ₹499 a month / ₹4,990 a year | 5 | 1,000 | Suppliers & purchase bills, customer messaging |
| Pro | ₹999 a month / ₹9,990 a year | 20 | No limit | Suppliers & purchase bills, customer messaging |

Phase 20 adds the **AI assistant** to Growth (200 questions a month) and Pro (1,000), also
placeholders. See [ASSISTANT.md](ASSISTANT.md).

These are starting values for PaviqLabs to set, not researched pricing. Every plan includes
customers, sales, invoices, payments, stock, expenses, tasks, collections and reports.

## Limits and features (enforced by the API)

| What | Rule | Where |
| --- | --- | --- |
| Team members | Members + open invitations ≤ plan limit. Re-inviting the same email doesn't take a new seat. When an invitee accepts, only actual members are counted (their invitation already held a seat). | `check_member_limit` (adding a member, sending an invitation, accepting one) |
| Sales a month | Sales recorded this calendar month (IST, cancelled ones included) < limit. Checked while the business row is locked for numbering, so two sales at once can't both get past it. | `check_sales_limit` (new sale) |
| Paid features | Recording/changing suppliers and purchase bills, and sending messages to customers, need a plan with that feature. Viewing never does. | `require_permission(..., feature=...)` |

Limits only stop **new** things. Moving to a smaller plan never hides or deletes data, and
existing team members keep access. Staff who lack the permission see the normal "no permission"
message, not an upgrade prompt they can't act on. Errors use code `PLAN_LIMIT_REACHED` or
`FEATURE_NOT_IN_PLAN` (HTTP 403) with a plain explanation and where the owner can upgrade.

## The subscription lifecycle

One `subscriptions` row per business.

1. **New business**: `TRIAL_DAYS` (14) of Growth (`TRIALING`). Businesses that existed before
   Phase 19 also got a 14-day trial from the day the migration ran.
2. **Trial ends** without a payment → Starter (`ACTIVE`, no end date). Reminder email 3 days before.
3. **Paying** buys one period (a calendar month or year, same IST day and time; 31 Jan + 1 month
   = 28/29 Feb). **Nothing is charged automatically.**
   - Same plan again = renewal: the new period follows what's already paid for (pay early,
     lose nothing).
   - A more expensive plan starts now; the unused part of the current paid period comes off the
     price (whole days left ÷ days in the period × what the period was worth). Counting whole
     days keeps the price the same all day, so the amount the owner confirms is exactly what's
     charged. Yearly → monthly upgrades must wait for the period to end.
   - A cheaper plan starts when the current paid period ends.
   - Plan changes are blocked while a next period is already paid for (renewal queued).
4. **Period ends** without renewal → `PAST_DUE` for `BILLING_GRACE_DAYS` (7) with features kept,
   then Starter. Reminder emails 7 days and 1 day before the end, on the day it ends, and when
   the business moves to Starter.
5. Renewing during grace starts the new period that day.

The worker's `billing_lifecycle` task (every 15 minutes) starts queued periods, ends trials and
periods and queues the emails; each step is idempotent (reminders are recorded on the
subscription so each goes once). Billing emails go to every owner with a confirmed email.

## Payments (Razorpay)

Razorpay **Orders + Standard Checkout**, one-time payments (UPI, cards, net banking, wallets):

1. `POST /billing/checkout` works out the amount on the server, creates a Razorpay order and a
   `billing_payments` row (`CREATED`). A repeated click within 30 minutes reuses the order.
2. The browser opens Razorpay Checkout (`checkout.razorpay.com`, allowed in the CSP). Card/UPI
   details are entered on Razorpay's pages only.
3. `POST /billing/payments/{id}/verify` checks the signature
   (`HMAC_SHA256(order_id|payment_id, key_secret)`), asks Razorpay for the payment, checks it
   belongs to that order and amount, captures it if only authorised, and only then grants the
   period (`PAID`, invoice number, period dates). Repeating it changes nothing.
4. Razorpay's webhook (`POST /api/v1/webhooks/razorpay`, `X-Razorpay-Signature` =
   `HMAC_SHA256(raw body, webhook secret)`) does the same for `payment.captured` / `order.paid`,
   so a payment is never lost if the browser closes. `payment.failed` is recorded. Unknown
   orders and wrong amounts are ignored.

The payment row is locked while it's granted, so the browser and webhook arriving together
grant the period once. Failed attempts stay in the history with Razorpay's reason.

**Test mode** (`PAYMENT_PROVIDER=fake`, the default in development): a dialog stands in for
Razorpay ("Complete test payment" / "Decline payment"); no money moves and receipts say so.
Staging/production refuse to start with it.

### Invoices

Every paid record with an amount above ₹0 gets a number in sequence per financial year:
`PB/2026-27/0001`. With `BILLING_SELLER_GSTIN` set, the PDF is a **GST tax invoice**: the price
includes `BILLING_GST_RATE` (18%) GST, split into taxable value and CGST+SGST/UTGST (business in
the same state as PaviqLabs) or IGST, SAC 998314, place of supply from the business's GSTIN or
state. Without a GSTIN it's a **payment receipt** with no tax lines. Seller and buyer details are
snapshotted when the payment is confirmed.

## Platform admin console (`/admin`)

For PaviqLabs staff only, and **separate from business roles**:

- Access comes from the `platform_admins` table, granted **only from the command line**:

  ```bash
  docker compose exec backend python -m app.cli platform-admin grant someone@paviqlabs.com --role ADMIN
  docker compose exec backend python -m app.cli platform-admin revoke someone@paviqlabs.com
  docker compose exec backend python -m app.cli platform-admin list
  ```

  The person needs an existing account with a confirmed email. Revoking takes effect on their
  next request.
- Roles: **ADMIN** (everything) and **SUPPORT** (view businesses, billing and the audit log only).
- Admin API routes answer **404** to everyone else, require a confirmed email and a sign-in from
  the last `PLATFORM_ADMIN_SESSION_HOURS` (12; refreshing doesn't extend it).
- Staff see business details (name, place, GSTIN, owners' names and emails), the plan, usage
  counts and billing records. They **never** see a business's customers, products, sales or
  payments, and being a platform admin gives no access to any business's screens or API.
- Actions (each needs a note): extend a trial, record a bank transfer or complimentary period
  (amount 0, no invoice), suspend / lift a suspension, edit plans (Starter must stay free and
  available; paid plans need a price).
- Every action is written to `platform_audit_logs` (who, what, which business, IP) and, when it
  affects a business, to that business's activity log as "PaviqBiz support" (without the staff
  member's name).

**Suspension** blocks every business API for that business (`ORGANIZATION_SUSPENDED`), and the
app shows members a full-page explanation with the reason, other businesses to switch to, and
log out. Data is kept.

## Configuration

| Setting | Default | Notes |
| --- | --- | --- |
| `PAYMENT_PROVIDER` | `fake` in development/test, `disabled` elsewhere | `razorpay`, `fake`, `disabled` |
| `RAZORPAY_KEY_ID` | — | Public; sent to the browser for Checkout |
| `RAZORPAY_KEY_SECRET` | — | Secret; server only |
| `RAZORPAY_WEBHOOK_SECRET` | — | Secret set on the Razorpay webhook |
| `BILLING_SELLER_NAME` / `_ADDRESS` / `_GSTIN` / `_STATE` | PaviqLabs / — | Printed on invoices; GSTIN switches on tax invoices |
| `BILLING_GST_RATE` | 18 | Percent, included in plan prices |
| `BILLING_SUPPORT_EMAIL` | — | Shown on the billing screen and invoices |
| `TRIAL_DAYS` | 14 | 0 = new businesses start on Starter |
| `BILLING_GRACE_DAYS` | 7 | Days of features after a paid period ends |
| `PLATFORM_ADMIN_SESSION_HOURS` | 12 | Staff must sign in again after this |
| `PUBLISH_PRICING` | false | Show prices, limits, trial and grace days on the public website (`GET /api/v1/public/pricing`). While off, the website still shows the plans' names and which features each includes, with "Price announced soon". Turn on only after the plan values are approved |

## Known limitations

- No automatic renewal (UPI AutoPay / card mandates) and no refunds from the app: refunds are
  made in the Razorpay dashboard and recorded by hand.
- No coupons, discounts other than the upgrade credit, add-ons, or per-seat pricing.
- Prices and limits are launch placeholders for PaviqLabs to decide.
- No credit notes; correcting an issued invoice needs an accountant's process outside the app.
- The admin console has no impersonation ("log in as") by design, and no data export.
- Only owners see plan and billing details; staff learn about limits from the error message.
