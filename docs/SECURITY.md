# Security

## Baseline (status)

| Control                                  | Status                                          |
| ---------------------------------------- | ----------------------------------------------- |
| Secrets via environment variables only   | ✅ Phase 1 (`.env` git-ignored, `.env.example` documented) |
| Strong `SECRET_KEY` enforced outside dev | ✅ Phase 1 (app refuses to start)               |
| CORS allow-list, no wildcard outside dev | ✅ Phase 1                                      |
| Server-side validation (Pydantic)        | ✅ Phase 1                                      |
| No stack traces to clients               | ✅ Phase 1 (centralized handlers, tested)       |
| SQL injection protection                 | ✅ ORM / bound parameters only — no string-built SQL |
| No secrets/PII in logs                   | ✅ Phase 1 (no bodies or query strings logged)  |
| Containers run as non-root               | ✅ Phase 1                                      |
| PostgreSQL bound to localhost (dev)      | ✅ Phase 1                                      |
| Password hashing (Argon2id)              | ✅ Phase 2                                      |
| HTTP-only, SameSite=Lax cookies (Secure outside dev) | ✅ Phase 2                          |
| Refresh-token rotation + reuse detection | ✅ Phase 2                                      |
| Immediate revocation on logout           | ✅ Phase 2 (session checked on every request)   |
| Permission-based authorization           | ✅ Phase 2 (`app/core/permissions.py`)          |
| Tenant isolation + isolation tests       | ✅ Phase 2 (`tests/test_tenant_isolation.py`; extend per module) |
| CSRF: Origin check + SameSite            | ✅ Phase 2                                      |
| Login rate limiting                      | ✅ Phase 2 per IP + email; Phase 11 adds a per-account backstop and Nginx `limit_req` |
| Audit log of important actions           | ✅ Phase 2 (`activity_logs`)                    |
| HTTPS, HSTS, security headers            | ✅ Phase 11 (Nginx HSTS; API + web app headers, CSP) |
| Managed DB: private network, TLS, backups| ✅ Phase 11 (documented setup, scripts, restore checks) |
| Every API route authenticated unless allow-listed | ✅ Phase 11 (`tests/test_route_security.py`) |
| Dependency vulnerability audits          | ✅ Phase 11 (`pip-audit`, `npm audit` in CI)    |
| Hardened production containers           | ✅ Phase 11 (read-only, no capabilities, localhost ports) |
| Cost and supplier data owner-only        | ✅ Phase 14 (`suppliers:*` / `purchases:*` not given to staff; `cost_price` blanked in every product response for them; tested) |
| Signup rate limit                        | ✅ Audit 2026-12 (10 per IP per hour, in addition to Nginx) |
| `.xlsx` zip-bomb / XML entity protection | ✅ Audit 2026-12 (unzipped size, ratio and part-count caps; `defusedxml`) |
| Post-login redirect can't leave the site | ✅ Audit 2026-12 (`safeNextPath` rejects control characters and resolves the URL) |
| Webhook bodies capped while streaming    | ✅ Audit 2026-12 (oversized bodies refused before buffering; signature compares can't crash) |
| Request IDs sanitised                    | ✅ Audit 2026-12 (`X-Request-ID` limited to `[A-Za-z0-9._:-]{1,64}`) |
| Nginx: unknown hosts dropped, headers on every location | ✅ Audit 2026-12 (catch-all `default_server`, shared header snippet, no TLS session tickets, dotfiles blocked) |

## Rules for every endpoint

Every protected endpoint must check, in this order:

1. The user is authenticated.
2. The user is a member of the organization (from the session — **never** trust an
   `organization_id` sent by the client).
3. The user's role allows the operation.
4. The requested resource belongs to that organization (`resource.organization_id ==
   current_org.id`); otherwise respond **404**.

Every new module ships with a test proving user A cannot read, list, update or delete user B's
records.

## Authentication design (implemented in Phase 2)

| Cookie | Contents | Path | Lifetime |
| --- | --- | --- | --- |
| `pb_access` | HS256 JWT: user id + session id (no role, no organization) | `/` | 15 min |
| `pb_refresh` | 256-bit random token (only its SHA-256 is stored) | `/api/v1/auth` | 7 days, rotated on use |
| `pb_session` | `1`, a hint for the Next.js proxy to redirect; never trusted by the API | `/` | 7 days |

All are HTTP-only and `SameSite=Lax`, and `Secure` unless `ENVIRONMENT` is development or test.

- **Every request** re-loads the session row (revoked? expired?), the user (active?) and, for
  business endpoints, the membership and role from the database. Logout, removal from a business
  and role changes therefore take effect immediately, not when a token expires.
- **Rotation and reuse detection:** each refresh revokes the old token and issues a new one in
  the same family. Presenting a revoked token revokes the whole family (likely theft).
- **Login:** identical error for unknown email and wrong password; the password check runs even
  for unknown emails (uniform timing). 5 failures per IP + email per 15 minutes → `429`.
- **CSRF:** state-changing requests whose `Origin` is neither the API itself nor listed in
  `CORS_ORIGINS` are rejected; SameSite=Lax is the second layer.
- **Signup** reveals whether an email is registered (`409`). An accepted usability trade-off;
  revisit together with email verification.
- Passwords: 8–128 characters, not only letters or only digits. Hashes are upgraded automatically
  when Argon2 parameters change.
- **Android app (Mobile M1):**
  - The app signs in through `/auth/mobile/*`, which returns the same tokens in the response
    body instead of cookies.
  - The access JWT is sent as `Authorization: Bearer`. When that header is present it is the
    only credential read. It's the same session-bound token, so revocation, tenancy and
    permissions are unchanged, and browsers can't attach it on their own (no CSRF exposure).
  - On the device, the refresh token lives in Android Keystore-backed SecureStore, excluded from
    backup; the access token stays in memory only.
  - Sign-out clears both, plus all cached data.
  - Release builds refuse a non-HTTPS API address.
  - `EXPO_PUBLIC_*` values are public: no server credentials there. See
    [MOBILE_APP.md](MOBILE_APP.md).

## Production hardening (Phase 11)

**Headers.** Every API response: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
`Referrer-Policy: no-referrer`, `Content-Security-Policy: default-src 'none'; frame-ancestors
'none'`, `Cache-Control: no-store` (business data must not be cached). The web app sends a CSP
(`default-src 'self'`, no third-party scripts, frames or plugins; `connect-src` limited to the API),
`X-Frame-Options`, `Permissions-Policy` and `Referrer-Policy`. Nginx adds HSTS. `script-src` needs
`'unsafe-inline'` for Next.js's inline bootstrap: nonces would force every page to render
dynamically, which the app's partial prerendering doesn't support.

**Client IPs.** Rate limits and audit logs rely on the client IP. Nginx takes it from
`CF-Connecting-IP` only for Cloudflare's address ranges and **overwrites** `X-Forwarded-For`
(it used to append, which let a client choose the IP the API saw and dodge the login limiter).
The API container only listens on 127.0.0.1.

**Login limits.** 5 failures per (IP, email) per 15 minutes, plus 20 per email from any IP (a
backstop against spreading attempts over many addresses; the trade-off is that someone can delay a
specific account's logins for 15 minutes). Nginx allows 10 requests/minute per IP to
`/api/v1/auth/` (burst 20) and 20/second to the rest of the API. The limiter's memory is bounded.

**Production config guard.** The API won't start in staging/production with a weak `SECRET_KEY`,
`*` origins or `COOKIE_SECURE=false`, nor in production with non-https origins.

**Regression tests.** `test_route_security.py` fails if any `/api/v1` route other than the
public auth endpoints can be reached without a session. `test_security_headers.py` checks headers
on normal responses, errors, early origin-check rejections and CORS preflights.

**Audits (CI).** `pip-audit` on backend runtime dependencies and `npm audit --omit=dev` (high+)
on the frontend's shipped dependencies: both clean at release. Accepted: 9 high findings in
frontend *dev* tooling (`braces` ReDoS via the shadcn CLI and the ESLint Next.js config). They run
only on developer/CI machines with our own inputs, and the suggested fixes are major downgrades.

**Data retention.** `app.maintenance.cleanup` (daily) deletes refresh-token sessions 30 days after
expiry (revoked-but-unexpired rows are kept for reuse detection) and read notifications older than
180 days. Activity logs are kept as the audit trail.

## Account management (Phase 13)

- **Emailed links**: 256-bit random tokens, stored as SHA-256 only; single use, claimed with one
  atomic `UPDATE … WHERE used_at IS NULL AND expires_at > now() RETURNING`; expiry 48 h (confirm),
  1 h (reset), 7 days (invitation). Issuing a new link revokes the previous one. The token travels in
  the URL **fragment** (not sent to servers, proxies or `Referer`) and in POST bodies; the app strips
  it from the address bar. The email body is never stored.
- **No account discovery**: "forgot password" answers identically for unknown emails and sends
  nothing. (Signup still reveals registered emails: accepted trade-off, see above.)
- **Password reset** signs the account out everywhere; **password change** signs out every other
  device. Both send a "password changed" email with a link to reset if it wasn't them.
- **Rate limits** on everything that sends email (forgot password per IP and per email, confirmation
  resend per user, invitations per business) and on wrong current passwords.
- **Invitations** require the inviter's own email to be confirmed (anti-spam), are bound to one
  email address (a different signed-in user gets `403`), and joining via the link confirms the
  invitee's email.
- **Production config** refuses to start without SMTP (`EMAIL_BACKEND=smtp`, `SMTP_HOST`), with a
  `localhost` sender or `APP_URL`, with unencrypted SMTP, or with a non-https `APP_URL`. The console
  backend (which prints links) only works in development.
- Logs record email ids, templates and statuses, never addresses, subjects or links.

## Invoices (Phase 12)

- Invoice and receipt PDFs are generated per request from the tenant's own records (scoped
  lookups: other businesses' ids return 404), sent with `Cache-Control: private, no-store`, and
  never stored on disk. User-entered text is escaped before layout (no markup injection into the
  PDF engine). Filenames are sanitised in `Content-Disposition`.

## Reports & exports (Phase 10)

- Reports need `reports:view` (OWNER only): they show business-wide money, including expenses
  and salaries.
- CSV exports neutralise spreadsheet formulas: text cells starting with `=`, `+`, `-`, `@`, tab or
  CR get a leading `'`, so a customer named `=HYPERLINK(…)` can't run in Excel. Responses are
  `Cache-Control: no-store`.

## Customer messaging (Phase 17)

- WhatsApp access tokens and app secrets are encrypted at rest (Fernet) and write-only in the API.
- The WhatsApp webhook is public but verified: unguessable per-business path key, verify token for
  Meta's GET check, HMAC-SHA256 signature (`X-Hub-Signature-256`, constant-time compare) on every
  POST, 1 MB body cap. Rejected requests get a bare 403.
- Consent is enforced on the server (at queue time and again at send time); STOP replies opt out.
- Message previews are stored for the business's own log; activity entries record only kind and
  channel. Template variables are stripped of new lines before sending.

## AI assistant (Phase 20)

- The model has no database access: only fixed tools that validate input, check the person's
  permission and call existing services with their tenant context. Tools a role can't use
  aren't offered and are refused if called.
- Actions are proposals only; they run after the person confirms, with permissions re-checked.
  Text inside business data can't trigger anything on its own (prompt-injection safe by design).
- Conversations are private to the asker. Questions and the figures looked up are sent to
  Anthropic; tool results leave out phone numbers, emails and GSTINs. The API key stays on
  the server. Logs hold ids and counts, never question or answer text.
- Off by default; no fake answers exist anywhere in the product.

## Plans, billing and platform admin (Phase 19)

- Plan limits and paid features are enforced by the API (`PLAN_LIMIT_REACHED`,
  `FEATURE_NOT_IN_PLAN`); the UI only mirrors them.
- Payment amounts are computed on the server. A period is granted only after the Checkout
  signature matches (HMAC-SHA256 with the key secret, constant-time compare) **and** Razorpay
  confirms the payment is captured for that order and amount. The webhook needs a valid
  `X-Razorpay-Signature`; unknown orders and wrong amounts are ignored. Granting locks the row,
  so it happens once. The Razorpay key secret and webhook secret stay on the server; card/UPI
  details are entered on Razorpay's pages only (CSP allows `checkout.razorpay.com` scripts and
  Razorpay frames, nothing else).
- Platform administration is separate from business roles: a `platform_admins` row, granted
  only from the server's command line, required on every admin request (re-read each time).
  Admin routes return 404 to non-staff, need a confirmed email and a sign-in from the last 12
  hours. SUPPORT is read-only. Staff never see customers, sales or money, and can't use any
  business's API. Every staff action goes to `platform_audit_logs` and to the business's own
  activity log. No impersonation.
- Suspension blocks every business API for the business (checked with membership on each
  request).

## Languages and installable app (Phase 18)

- The service worker caches only the offline page and one icon. It never caches pages or API
  responses, so a shared or lost phone doesn't hold business data offline, and one person's data
  can't be shown to the next person who signs in.
- The language cookie (`pb_locale`) holds only `en`/`hi`/`mr`; it is not a security setting.

## Never

- Commit `.env`, keys or credentials.
- Log passwords, tokens, cookies or full request bodies.
- Return password hashes or internal fields from the API.
- Give the AI assistant (future) direct database access — it must use the same authorized APIs.

## Reporting

Report suspected vulnerabilities privately to the PaviqLabs engineering lead, not in public issues.
