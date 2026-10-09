# Customer messaging (Phase 17)

PaviqBiz can send **invoices, payment receipts, statements and payment reminders** to customers by
**WhatsApp** (from the business's own WhatsApp Business number, through Meta's WhatsApp Cloud API)
or by **email** (through PaviqBiz's email service, with the business as sender name and reply-to).

Every message is queued and sent by the background worker. You can see each one's status (Sending…,
Sent, Delivered, Read, Failed) on the Messages page, on the customer's page, and in the API.

## How it behaves

| Topic | Rule |
| --- | --- |
| Consent | WhatsApp is only sent to customers whose agreement was recorded (who, when and how). A recorded opt-out, or the customer replying **STOP**, stops WhatsApp at once. **START** opts them back in. Email goes out unless the customer opted out. Consent is re-checked when the worker actually sends. |
| Templates | WhatsApp only allows business-initiated messages that use **approved templates**. PaviqBiz uses four Utility templates (below). Invoice, receipt and statement templates carry the PDF as a document header. |
| Retries | Temporary failures (WhatsApp throttling or outage, timeouts, email server down) are retried with backoff: 1, 2, 4, 8 minutes, up to **5 attempts**, then marked Failed ("Gave up after 5 tries"). Permanent refusals (bad token, template not approved, number not on WhatsApp, address refused) fail at once with a plain-English reason. Failed messages can be retried from the log. |
| Delivery status | WhatsApp reports sent, delivered, read and failed through the webhook. Updates can arrive out of order; a status never moves backwards. Email can only be confirmed as accepted by the email server (Sent). Inbox delivery, bounces and opens aren't tracked. |
| Costs | Meta bills the business's WhatsApp account directly, not through PaviqBiz. The business enters its current rate per Utility message (₹). Each message carries that estimate; WhatsApp's status updates say whether it was actually billable (e.g. free within an open customer-service window). The Messages page shows this month's count and estimated spend. |
| Limits | An optional monthly cap on WhatsApp messages: once reached, WhatsApp sending is refused with the reason. Email is unaffected. |
| Who | Owners connect WhatsApp, set templates, cost and limit (`messaging:manage`). Owners and staff send and see messages (`messages:send`, `messages:view`) and record consent (`customers:update`). |
| Secrets | The access token and app secret are encrypted at rest (Fernet; `DATA_ENCRYPTION_KEY`, else derived from `SECRET_KEY`) and never returned by the API. If the key changes, re-enter them. |

## Connecting WhatsApp (for a business)

1. In **Meta Business Suite**, create (or use) a WhatsApp Business account and add the business's
   phone number. Complete business verification if Meta asks for it.
2. In **developers.facebook.com**, create an app of type *Business*, add the **WhatsApp** product
   and connect the WhatsApp Business account.
3. Create a **system user** with the *WhatsApp Business Management* and *WhatsApp Business
   Messaging* permissions, and generate a **permanent access token** for it.
4. In PaviqBiz, go to **Settings → Messaging** and enter:
   - **Phone number ID** and **WhatsApp Business account ID** (WhatsApp → API setup);
   - the **access token** (from step 3);
   - the **app secret** (App settings → Basic).

   Press **Check connection**. It reads the number's details from WhatsApp, and nothing is sent.
5. In the Meta app → WhatsApp → **Configuration**, set the **Callback URL** and **Verify token**
   shown in Settings → Messaging, and subscribe to the **messages** webhook field.
6. In **WhatsApp Manager → Message templates**, create the four templates below (category
   **Utility**, language as set in Settings, default `en`). Wait for approval, then turn on
   **Send by WhatsApp**.
7. Enter the current **cost per message** from Meta's pricing page and, if wanted, a monthly limit.

### Templates

`{{n}}` are filled in by PaviqBiz in this order. Template names can be changed in Settings if yours
differ.

| Name | Header | Body |
| --- | --- | --- |
| `paviqbiz_invoice` | Document | Hello {{1}}, here is invoice {{2}} from {{3}} for {{4}}. {{5}} Thank you for your business. |
| `paviqbiz_receipt` | Document | Hello {{1}}, we have received {{2}} against invoice {{3}}. Thank you for your payment. From {{4}}. |
| `paviqbiz_statement` | Document | Hello {{1}}, please find your statement of account from {{2}} for {{3}}. Balance due today: {{4}}. Please contact us if anything doesn't match. |
| `paviqbiz_payment_reminder` | none | Hello {{1}}, this is a reminder from {{2}}: {{3}} is pending on your account. {{4}} Please ignore this message if you have already paid. |

## Deployment settings

| Variable | Meaning |
| --- | --- |
| `WHATSAPP_PROVIDER` | `meta` (send for real), `disabled`, or `fake` (development only: accepts messages without sending). Unset = `fake` in development/tests, `disabled` elsewhere. |
| `WHATSAPP_GRAPH_URL` | Graph API base URL with version (default `https://graph.facebook.com/v23.0`). Move to newer versions as Meta retires old ones. |
| `API_PUBLIC_URL` | Public HTTPS base of the API, for the webhook URL shown to businesses (default `APP_URL`, since Nginx serves `/api` on the same domain). |
| `DATA_ENCRYPTION_KEY` | Fernet key for stored secrets (`python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`). Set it in production so rotating `SECRET_KEY` doesn't invalidate tokens. |

The webhook (`/api/v1/webhooks/whatsapp/<key>`) is public by design. Each business has its own
random key in the path. Meta's GET check needs that business's verify token, and every POST must be
signed with its app secret (HMAC-SHA256, `X-Hub-Signature-256`); anything else gets 403.

## Not done yet

- No customer replies inbox: replies other than STOP/START aren't stored. Free-form chat (within
  the 24-hour customer-service window) isn't supported; only templates are sent.
- No bulk or scheduled sending (e.g. reminders to every overdue customer); messages are sent one
  at a time by a person.
- Email bounces and complaints aren't processed. Opting a customer out of email is recorded by hand.
- Each business uses its own Meta app and token. Meta's Embedded Signup (one-click connection
  through a PaviqBiz Tech Provider app) isn't implemented.
- Cost estimates use the rate the business enters; PaviqBiz doesn't read Meta's invoices.
