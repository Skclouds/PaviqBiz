# Deployment & operations

Target for the ~50-business launch: **one application VM + managed PostgreSQL**, behind
Cloudflare. No Kubernetes, ECS or microservices at this scale.

```
Cloudflare (DNS, TLS, WAF, static caching)
      ↓  HTTPS (Full strict, Cloudflare origin certificate)
VM (2 vCPU / 4 GB, Ubuntu LTS)
  ├── Nginx      :80/:443  — the only public ports, only reachable from Cloudflare
  ├── frontend   127.0.0.1:3000  (Next.js container)
  └── backend    127.0.0.1:8000  (FastAPI container)
            ↓  TLS, private network
     Managed PostgreSQL 17 (automated backups + point-in-time recovery)
```

| File | Purpose |
| --- | --- |
| [`docker-compose.prod.yml`](../docker-compose.prod.yml) | Production containers: read-only filesystems, all Linux capabilities dropped, ports on 127.0.0.1, rotated logs, memory limits. Optional `local-db` profile for a self-hosted PostgreSQL. |
| [`.env.production.example`](../.env.production.example) | Every production setting, documented. |
| [`infra/nginx/paviqbiz.conf`](../infra/nginx/paviqbiz.conf) | Reverse proxy: TLS, HSTS, rate limits, `/api` → FastAPI, rest → Next.js. |
| [`infra/nginx/cloudflare-real-ip.conf`](../infra/nginx/cloudflare-real-ip.conf) | Trust Cloudflare's IP ranges for the real client IP. |
| [`scripts/deploy.sh`](../scripts/deploy.sh) | Pull → back up → migrate → restart → wait for health. Also the rollback tool. |
| [`scripts/backup-db.sh`](../scripts/backup-db.sh), [`restore-db.sh`](../scripts/restore-db.sh), [`backup-restore-check.sh`](../scripts/backup-restore-check.sh) | Backups, restores and restore tests. |
| [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) | Tests, audits, E2E; pushes images to GHCR on `main`. |
| [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml) | Manual production deploy over SSH. |

## 1. One-time server setup

1. **VM**: Ubuntu LTS, 2 vCPU / 4 GB. Install Docker Engine + the compose plugin, Nginx, `git`,
   `curl`. Enable unattended security upgrades. Intel/AMD (x86_64) and Arm (aarch64, e.g.
   Oracle Cloud Ampere A1) both work: CI pushes images for `linux/amd64` and `linux/arm64`
   from `main`, and Docker pulls the right one for the server.
2. **Firewall**: allow 22 from your office/VPN IPs only; allow 80/443 **only from Cloudflare's
   ranges** (same list as `cloudflare-real-ip.conf`). Everything else closed. SSH: keys only,
   no root login, no passwords.
3. **Database** (managed, recommended): PostgreSQL 17, private networking, TLS required,
   automated backups with ≥ 7 days of point-in-time recovery, not publicly reachable. Create a
   `paviqbiz` user that owns the `paviqbiz` database.
4. **Cloudflare**: proxied DNS record for the app's domain; SSL mode **Full (strict)**; create an
   Origin Certificate and save it as `/etc/ssl/paviqbiz/origin.pem` + `origin.key` (`chmod 600`).
5. **Nginx**:
   ```bash
   sudo cp infra/nginx/paviqbiz.conf /etc/nginx/sites-available/paviqbiz
   sudo mkdir -p /etc/nginx/snippets
   sudo cp infra/nginx/cloudflare-real-ip.conf infra/nginx/paviqbiz-security-headers.conf \
     /etc/nginx/snippets/
   # paviqbiz.conf has its own catch-all default_server (drops unknown Host names), so the
   # distribution's default site must go:
   sudo rm -f /etc/nginx/sites-enabled/default
   # set server_name (and the redirect target) to the real domain, then:
   sudo ln -s /etc/nginx/sites-available/paviqbiz /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx
   ```
6. **App directory** (a checkout of this repo, for the compose file and scripts):
   ```bash
   sudo mkdir -p /opt/paviqbiz && sudo chown deploy: /opt/paviqbiz
   git clone <repo-url> /opt/paviqbiz && cd /opt/paviqbiz
   cp .env.production.example .env && chmod 600 .env   # fill in every CHANGE_ME
   ```
   If the GHCR packages are private, log in once:
   `echo <read:packages token> | docker login ghcr.io -u <user> --password-stdin`.

The API refuses to start in production with a weak `SECRET_KEY`, `*` or `http://` CORS origins,
or insecure cookies. `/docs` and `/openapi.json` are disabled.

## 2. Release flow

1. Merge to `main` → CI runs lint, types, unit tests, dependency audits and the Playwright E2E
   suite against the full Docker stack, then pushes
   `ghcr.io/<owner>/paviqbiz-backend|frontend:<commit sha>` (and `:latest`).
2. Deploy, either from GitHub (**Actions → Deploy → Run workflow**, enter the commit SHA; the
   `production` environment should require a reviewer) or on the server:
   ```bash
   cd /opt/paviqbiz && git fetch && git checkout <sha>
   IMAGE_TAG=<sha> ./scripts/deploy.sh
   ```
   `deploy.sh` pulls the images, **backs up the database**, runs `alembic upgrade head`, restarts
   the containers and waits for `/readiness` and the web app; it prints logs and stops if they
   don't come up. Each successful deploy is appended to `deployments.log`.
3. **Rollback**: `IMAGE_TAG=<previous sha> ./scripts/deploy.sh` (see `deployments.log`). Migrations
   are written to be backward compatible with the previous release; if one isn't, run
   `docker compose -f docker-compose.prod.yml run --rm backend alembic downgrade <rev>` first, or
   restore the pre-deploy backup.

Deploy secrets for the workflow (Settings → Environments → production): `DEPLOY_HOST`,
`DEPLOY_USER`, `DEPLOY_PATH` (`/opt/paviqbiz`), `DEPLOY_SSH_KEY` (a key only for deploys),
`DEPLOY_KNOWN_HOSTS` (`ssh-keyscan <host>` output, verified).

## 3. Backups & restore

| Layer | What | Retention |
| --- | --- | --- |
| Managed PostgreSQL | Automated snapshots + point-in-time recovery | Provider setting (≥ 7 days) |
| `scripts/backup-db.sh` | Nightly logical dump, verified, off-site copy via `BACKUP_UPLOAD_CMD` | `BACKUP_KEEP_DAYS` locally (14) + your bucket's lifecycle rule (e.g. 90 days) |
| Before every deploy | `deploy.sh` runs the same backup | as above |

Cron on the VM (`crontab -e` as the deploy user; times are server time, UTC):

```cron
# 02:30 IST nightly backup (+ off-site upload + healthchecks ping)
0 21 * * *  cd /opt/paviqbiz && set -a && . ./.env && ./scripts/backup-db.sh >> /var/log/paviqbiz-backup.log 2>&1
# 1st of the month: prove the latest backup restores
0 22 1 * *  cd /opt/paviqbiz && ./scripts/backup-restore-check.sh "$(ls -t /var/backups/paviqbiz/*.dump | head -1)" >> /var/log/paviqbiz-backup.log 2>&1
```

Dumps hold every business's data: they're created `chmod 600`, and the off-site bucket must be
private and encrypted. Set `BACKUP_PING_URL` so you're alerted if backups stop.

**Restore** (e.g. after a bad data change):

```bash
docker compose -f docker-compose.prod.yml stop backend frontend
./scripts/backup-db.sh                                      # keep the current state too
RESTORE_DATABASE_URL="$BACKUP_DATABASE_URL" ./scripts/restore-db.sh /var/backups/paviqbiz/<file>.dump --yes
docker compose -f docker-compose.prod.yml up -d && curl -fsS http://127.0.0.1:8000/readiness
```

For "undo the last hour", point-in-time recovery on the managed database is faster and loses less.
Practise a restore before launch and after any change to the backup setup.

## 4. Monitoring

| Check | How | Alert when |
| --- | --- | --- |
| Uptime | UptimeRobot / Better Stack on `https://<domain>/readiness` every minute (checks the API **and** the database) | 2 failures in a row |
| Background worker | Same tool on `https://<domain>/worker-health` (503 if no worker checked in for 2 minutes; also reports `jobs_due` and `jobs_dead`) | 2 failures in a row; `jobs_dead` > 0 |
| Web app | Same tool on `https://<domain>/login` | 2 failures in a row |
| Backups | `BACKUP_PING_URL` (healthchecks.io), expected daily | a day is missed |
| Errors | Ship container logs (JSON, one line per request with `request_id`, `status`, `duration_ms`, `user_id`, `organization_id`) to a log service (Better Stack, Grafana Loki, CloudWatch) | `status >= 500` above a few per 5 minutes; `auth.login_rate_limited` spikes |
| Slow requests | Same logs | `duration_ms > 2000` on many requests |
| Server | Provider metrics / node exporter | disk > 80 %, memory > 90 %, CPU high for 10 min |
| Database | Managed DB metrics | storage > 80 %, connections near the limit, replication/backup failures |
| Certificates | Cloudflare manages the edge; the origin certificate lasts up to 15 years | — |

Locally: `docker compose -f docker-compose.prod.yml logs -f backend`. Every API response carries
`X-Request-ID`; ask users for it (or find it in the logs) to trace a problem. Logs never contain
passwords, tokens, cookies, request bodies or query strings.

## 5. Background worker

The `worker` container (same image as the backend, `python -m app.worker`) runs:

| Work | When |
| --- | --- |
| Task reminders: in-app notification + email to the person (if their email is confirmed) | every minute, all businesses |
| Promise-to-pay alerts (in-app): due today and not yet kept; missed yesterday | 09:30 IST |
| Retrying failed emails (confirmation, reset, invitation, password-changed notice), each with a fresh link | 1, 2, 4, 8, 16, 32 minutes after a failure (about an hour), then marked dead |
| Re-queueing jobs left running by a crashed worker | every 5 minutes |
| Daily cleanup (expired sessions, old notifications, used links, email log, finished jobs) | 03:00 IST (no cron needed) |

Jobs live in the `jobs` table, so they survive restarts and deploys (`deploy.sh` restarts the worker with
the rest; it finishes the job in hand on SIGTERM). Running two workers is safe but unnecessary.

```bash
docker compose -f docker-compose.prod.yml exec worker python -m app.worker status
```

prints queue counts, the last run of each periodic task and the live workers. **Dead jobs** (failed
every retry) stay for 90 days with their `last_error`; look at them when `jobs_dead` rises:

```sql
SELECT kind, attempts, last_error, finished_at FROM jobs WHERE status = 'DEAD' ORDER BY finished_at DESC;
```

To retry one after fixing the cause: `UPDATE jobs SET status='QUEUED', run_at=now(), attempts=0 WHERE id='…';`

## 5b. Customer messaging (WhatsApp)

Set `WHATSAPP_PROVIDER=meta` (or leave unset to keep WhatsApp off), `DATA_ENCRYPTION_KEY` (a Fernet
key, so rotating `SECRET_KEY` doesn't invalidate stored tokens) and, if the API isn't served under
`APP_URL`, `API_PUBLIC_URL`. Each business then connects its own WhatsApp number in Settings →
Messaging. Meta must be able to reach `https://<domain>/api/v1/webhooks/whatsapp/…` (it already is,
through Nginx's `/api` route). Full guide: [MESSAGING.md](MESSAGING.md).

## 5b2. Plans and billing (Razorpay)

1. In the Razorpay dashboard (live mode after KYC): create API keys and set
   `PAYMENT_PROVIDER=razorpay`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` in the server's `.env`
   (never in the repository or the frontend; only the key id reaches the browser).
2. Add a webhook to `https://<your-domain>/api/v1/webhooks/razorpay` for `payment.captured`,
   `order.paid` and `payment.failed`, with a random secret in `RAZORPAY_WEBHOOK_SECRET`.
3. Keep automatic capture on (the app also captures authorised payments itself).
4. Set `BILLING_SELLER_NAME/ADDRESS/GSTIN/STATE` (GSTIN switches on GST tax invoices) and
   `BILLING_SUPPORT_EMAIL`.
5. Grant the first platform admin after they sign up and confirm their email:
   `docker compose exec backend python -m app.cli platform-admin grant you@paviqlabs.com --role ADMIN`.

The app refuses to start in staging/production with `PAYMENT_PROVIDER=fake`, or with Razorpay
selected but any key missing. The worker runs the subscription lifecycle every 15 minutes.
See [BILLING.md](BILLING.md).

## 5b3. AI assistant

Set `AI_PROVIDER=anthropic` and `ANTHROPIC_API_KEY` (from console.anthropic.com) to switch it
on. Business data is sent to Anthropic to write answers: update the privacy policy first. The
assistant is available on plans with the AI_ASSISTANT feature. See [ASSISTANT.md](ASSISTANT.md).

## 5c. Languages and the installable app

The backend image installs `fonts-lohit-deva` (and `uharfbuzz` via requirements) so Hindi/Marathi
text prints in PDFs. The web app is installable over HTTPS; `/sw.js` is served with
`Cache-Control: no-cache` so a new version is picked up at once. Nothing else is cached offline.
See [LOCALISATION.md](LOCALISATION.md).

## 6. Transactional email

Production sends through any SMTP provider: Amazon SES (`email-smtp.<region>.amazonaws.com`, port
587), Brevo (`smtp-relay.brevo.com`), Zoho, or Google Workspace. Before launch:

1. Choose a sending address on your own domain (e.g. `no-reply@yourdomain.in`) and set `EMAIL_FROM`.
2. Add the provider's **SPF** and **DKIM** DNS records, plus a **DMARC** record
   (`v=DMARC1; p=none; rua=mailto:…` to start). Without these, confirmation and reset emails land in
   spam.
3. Fill in `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURITY` (`starttls` for 587, `ssl` for 465),
   `SMTP_USERNAME`, `SMTP_PASSWORD`, and `APP_URL` (the https address links should open).
4. Sign up with a real address and check the confirmation email arrives (inbox, not spam), then
   test "Forgot password".

Every email is recorded in `email_messages` (`SENT` = accepted by the provider, `FAILED` with a short
reason). Watch for `email_failed` warnings in the logs. Bounces and complaints are tracked by the
provider; check its dashboard (automatic bounce handling is not built yet). Emails are sent during
the request (a few hundred ms with a real provider), so the app can tell the person immediately
whether it worked.

Locally, `docker compose` runs **Mailpit**: every email the app sends appears at
http://localhost:8025, and nothing reaches real inboxes.

## 7. Invoice PDFs

The backend image installs `fonts-dejavu-core` (DejaVu Sans has the ₹ sign). Outside Docker,
PDFs use DejaVu from the system font folders, or `PDF_FONT_DIR` if set; without it they fall back
to Helvetica and print "Rs." (a `pdf_font_missing` warning is logged). PDFs are generated on
request and not stored.

## 8. Scaling notes

- One backend process (`WEB_CONCURRENCY=1`) handles this load easily. The failed-login limiter
  and nothing else lives in process memory: before running several processes or servers, move it
  to Redis (`app/core/rate_limit.py`). Nginx's `limit_req` still applies across processes.
- `DB_POOL_SIZE` × processes must stay under the database's connection limit.
- Background work runs in one `worker` process (Phase 16). Several can run side by side if the
  queue ever backs up (`jobs_due` growing).
