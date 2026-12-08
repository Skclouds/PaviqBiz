# PaviqBiz Android app (Mobile Phase M1)

The Android app is a second client of the same FastAPI backend and PostgreSQL database as the
website. It has its own screens built with React Native. It stores no business records of its
own: everything comes from the API, with the same accounts, businesses, roles, plan limits,
tenant isolation and audit log as the web.

```
 Android app (mobile/, Expo)      Web app + website (frontend/, Next.js)
   Authorization: Bearer             HTTP-only cookies
              \                        /
               └──── HTTPS ── Nginx ──┘
                          │
                 FastAPI (backend/)  ── PostgreSQL 17 (one database)
```

## What M1 contains

| Area | Status |
| --- | --- |
| `mobile/` Expo SDK 57 project (React Native 0.86, TypeScript strict, Expo Router) | ✅ |
| Sign in / sign out with existing PaviqBiz accounts, session restore, secure token storage | ✅ |
| Business list and switching (server-checked membership) | ✅ |
| Home: this month's sales, money received, expenses, dues (with top debtors) and stock alerts from `GET /dashboard` | ✅ real data only |
| English, Hindi, Marathi (from the account's language setting) | ✅ app text; not yet native-speaker reviewed |
| Offline / timeout / session-ended / suspended-business messages with retry | ✅ (no offline mode) |
| Website `/download` page, header and footer links, landing-page "Get the app" band | ✅ |
| EAS build profiles: development, preview (APK), production (AAB) | ✅ configured; no cloud build run yet |
| Android App Links | Prepared, **not verified**: see below |

## What M2 (daily selling) adds

Tabs: **Home**, **Sales**, **Customers**, **Account** (the business switcher is under Account).

| Area | How it works |
| --- | --- |
| Customers | List with search and paging, add a customer (the server checks phone, email and GSTIN, and rejects a duplicate phone with a message next to the field), customer page with total sales, amount still to pay (`GET /sales/summary?customer_id=`), their sales, a call button, and "New sale for …" |
| New sale | Pick a customer (or walk-in), add products from a search list or type an item by name, set quantity and (optionally) a different price. Choose payment now: not now, full or part, with the method and reference |
| GST and totals | Worked out **only by the server**. "Check total" calls the new `POST /api/v1/sales/preview`, which runs the same code as saving (customer state, place of supply, CGST + SGST/UTGST or IGST) and saves nothing: no number used, no stock moved. If anything changes afterwards, the app asks to check again before **Save sale** is offered. Saving posts the same body to `POST /sales`, which recalculates everything. "Full" payment sends no amount, so the server takes its own exact total |
| Sale page | Lines, GST split, total, paid, balance, payments (voided ones struck through). **Record payment** starts with the balance the server reported; the server refuses more than is due |
| PDFs | Invoice and receipts are made by the server from saved records. The app downloads them with the person's session into its private cache folder, then **opens** them in the phone's PDF viewer (Android) or **shares** them (WhatsApp, email, Drive…). The folder is wiped on sign-out |
| Permissions | Buttons follow the role's permissions from the session: `sales:create`, `payments:create`, `customers:create`. The API checks again on every request |
| Unsure saves | If the connection drops while saving a sale or payment, the app says it couldn't confirm the save and asks the person to check the list before trying again. Writes are never retried automatically |

## What M3 (store operations) adds

Tabs are now **Home**, **Sales**, **Customers** and **More**. More lists only the modules the
person's role can use, plus Switch business and Account. Each module has a real route matching
the website's path (`/collections`, `/inventory`, `/expenses`, `/tasks`, `/purchases`), so App
Links can open it later.

| Module | What the app does | API |
| --- | --- | --- |
| Collections | Worklist of customers who owe money (All, Overdue, Due today, Promised, Broken promises) with the totals. A customer's page shows what they owe, how late they are, their promise and its outcome (worked out by the server from real payments), promises and follow-up history. It can record a promise to pay (amount and Today, Tomorrow or In a week), log a follow-up (call, WhatsApp, visit…), open or share the statement PDF, and show a **reminder message** (friendly or firm) that the person sends themselves through WhatsApp or the share sheet. PaviqBiz sends nothing | `/collections`, `/collections/summary`, `/customers/{id}/collections`, `…/promises`, `…/followups`, `…/reminder`, `…/statement.pdf` |
| Stock | Products that track stock, with All, Low and Out filters (the server's alerts). The dashboard's low-stock card links straight here. A product page shows its count, reorder level and stock history, and **Update stock** (add, remove or set a count, with a reason) for people with `inventory:receive`. The ledger stays on the server | `/inventory`, `/inventory/{id}/adjust`, `/inventory/{id}/transactions` |
| Expenses | This month's expenses and total (dates in India time). Add an expense: category, amount including GST, the GST part, how it was paid, payee and reference. Staff see only their own (the server decides) | `/expenses`, `/expenses/summary`, `/expense-categories` |
| Tasks | Open or done, mine or everyone's, with overdue and high-priority badges. Mark done or reopen (only where the server says `can_edit`). A new task has a title, details, priority and due date (none, today, tomorrow or in a week), assigned to the person creating it | `/tasks` |
| Purchases | Supplier bills with an "To pay" filter. A bill page shows lines, the GST split, payments and **Pay supplier**. **Record a bill**: pick a supplier and products or typed-in items, enter rates as on the supplier's bill and optional GST. "Check total" calls the new `POST /api/v1/purchases/preview` (same code as saving, nothing saved: no number, no stock in, no cost change), then Save bill. If the plan doesn't include purchases, the server's plan message is shown | `/purchases`, `/purchases/preview`, `/purchases/{id}/payments`, `/suppliers` |

Still on the website: editing or cancelling sales and bills, voiding payments, discounts, due
dates, adding suppliers and products, expense categories, assigning tasks to others, reports and
the assistant (reports and the assistant are planned for M4). Signing up and creating a business
also stay on the website.

## Authentication

The web keeps its HTTP-only cookies unchanged. A native app can't rely on browser cookies, so M1
adds three endpoints that reuse `AuthService`: the same users, sessions, login rate limits,
refresh rotation, reuse detection and revocation.

| Endpoint | Body | Returns |
| --- | --- | --- |
| `POST /api/v1/auth/mobile/login` | `{email, password}` | `{session, tokens}` (no cookies) |
| `POST /api/v1/auth/mobile/signup` | `{full_name, email, password, locale?}` | `201 {session, tokens}`; same rules and per-IP limit as the web signup, sends the confirmation email. The session has no business yet: the app asks for one (`POST /organizations`), which starts the free trial |
| `POST /api/v1/auth/mobile/refresh` | `{refresh_token}` | new `{session, tokens}`; the old refresh token is now used |
| `POST /api/v1/auth/mobile/logout` | `{refresh_token?}` (+ optional Bearer) | ends the session family |

- **Every other endpoint** accepts `Authorization: Bearer <access token>` as an alternative to the
  `pb_access` cookie (`access_token_from` in `backend/app/api/dependencies.py`).
  - It's the same short-lived JWT, tied to the same server-side session row, so revocation,
    suspension, tenancy and permissions behave identically.
  - When an `Authorization` header is present, it is the only credential used.
  - A browser never attaches this header by itself, so this adds no CSRF exposure.
- **Reuse detection:** presenting an already-used refresh token ends the whole session family
  (theft is assumed), exactly as on the web. Tested in `backend/tests/test_mobile_auth.py`.
- **On the device:**
  - The refresh token is kept in `expo-secure-store`: encrypted with the Android Keystore and
    excluded from Android Auto Backup by the library's config plugin.
  - The access token lives only in memory.
  - Nothing goes to AsyncStorage, logs or the URL.
- **Single-flight refresh:** concurrent 401s share one refresh request (`refreshSession` in
  `mobile/src/lib/api.ts`), so token rotation can't race.
- **Sign-out** calls the server, then always clears the secure store and the whole query cache,
  even when offline.
- **Switching business** goes through `POST /auth/switch-organization`; the server checks
  membership, and the cache is cleared so one business's numbers never show under another's
  name. The app never sends an organisation id as authority for reading data.
- **Not exposed:** signing up and email links stay on the web. Platform-admin sessions get
  nothing extra in the app.

## What M4 (business insight) adds

| Area | How it works |
| --- | --- |
| Reports | Under More (`reports:view`). Business summary, sales, payments received, expenses and customer dues, plus purchases and supplier dues for people who can see purchases. Periods: this month, last month, last 7 days, this or last financial year (April–March, India time). "Show by" day, month, customer, item, GST rate, method, category or supplier. The server's numbers appear as a table (swipe sideways), with totals and the server's notes. **Share as CSV** downloads `format=csv` and opens the share sheet (Sheets, Excel, WhatsApp, Drive). Column labels come from the server in English, as on the website |
| Notifications | Home shows "Notifications · N new" (refreshed every minute while open). The list marks items read, and **Mark all as read**. Tapping one opens its in-app screen (task, customer, low stock). Links that would leave the app (`https://…`, `//host`, `javascript:`) are never followed |
| Assistant | Under More (`assistant:use`). It first asks the server whether it's available: when off, not in the plan or over the monthly limit, it explains why and shows no question box. Answers show what they're **based on** (report and period). A proposed action (create a task) does nothing until **Confirm**, which the server runs through its normal service. Past conversations can be opened or deleted. Waits up to 180 s, matching the server and Nginx limits |

## Sign-up and trial in the app

New customers can install the APK and start without the website: **Create a free account**
(on the sign-in screen) → **Set up your business** (name only) → dashboard. Creating the
business starts the same free trial as the website (`TRIAL_DAYS` of the trial plan, then the
free Starter plan). The dashboard shows the plan: days left in the trial (amber in the last 3
days), the Starter plan, or a payment due. Upgrading and GST/invoice details stay on the website.

## What M5 (hardening) adds

- **Offline banner:**
  - Shown while the phone has no connection, through NetInfo connected to TanStack Query.
  - While offline, data requests pause instead of failing repeatedly, then refresh when the
    connection returns.
  - Nothing is queued or saved on the device; there is still no offline mode.
- **Calendar dates:** "Pick a date" opens Android's date dialog, alongside today, tomorrow and in
  a week (for promise and task dates).
- **Languages everywhere:** the crash screen now follows the account's language, and the last
  hard-coded English label was replaced. Tests check that every key exists in Hindi and Marathi
  with the same placeholders, and that Hindi and Marathi accounts see those languages.
- **Accessibility check:** a test opens eight main screens and fails if any button or choice has
  no name a screen reader (TalkBack) can read. Touch targets are at least 48 dp, and system font
  scaling is left on.
- **Safety fixes:** paths starting with `//` are rejected both as notification links and as the
  return path after sign-in.
- **Release setup:**
  - EAS manages version codes (`appVersionSource: "remote"`, production `autoIncrement`).
  - The only permissions are internet and network-state.
  - [ANDROID_RELEASE.md](ANDROID_RELEASE.md) has the step-by-step release checklist, Data safety
    answers based on what the app actually does, and a manual test plan for real phones.

## Configuration

| Variable | Where | Meaning |
| --- | --- | --- |
| `EXPO_PUBLIC_API_URL` | app build (EAS env or shell) | API origin. Must be `https://…` in release builds (the app refuses to start otherwise). Development default: `http://10.0.2.2:8000` (the Android emulator's address for your computer) |
| `EXPO_PUBLIC_WEB_URL` | app build | Optional link to the web app from the Account screen |
| `APP_LINKS_HOST` | app build | Production web domain for App Links (e.g. `paviqbiz.com`). Unset = no App Links intent filters |
| `NEXT_PUBLIC_ANDROID_APP_URL` | website build (repo variable in CI) | Real Google Play listing, or a real test-build link. Must be HTTPS; empty = "Android app coming soon" |
| `NEXT_PUBLIC_ANDROID_APP_CHANNEL` | website build | `play` (default) or `beta` (labels the link "Test version") |

`EXPO_PUBLIC_*` values are compiled into the app and readable by anyone with the APK. Never put
Anthropic, Razorpay, WhatsApp, SMTP or any other server credential there.

**Android package ID:** `com.paviqlabs.paviqbiz` (set in `mobile/app.config.ts`). It can't be
changed after the first Google Play release, so confirm it before the first upload.

## Running locally (Windows)

Prerequisites: Node 24, the backend running (Docker Compose or `uvicorn`), and either an
Android emulator (Android Studio → Device Manager) or a phone.

```powershell
cd mobile
npm install
npm start                 # Expo Go mode; press "a" to open on a running emulator
```

- **No web preview:** the app is Android-only (`platforms` in `app.config.ts`), so don't open
  `http://localhost:8081` or press `w`. The website is `frontend/`.
- **Expo Go vs development build:** `npm start` targets **Expo Go** (install it from Google Play,
  and match the Expo SDK version). Plain `npx expo start` defaults to a *development build*,
  because `expo-dev-client` is installed; that QR code only opens in a custom dev build. Press
  `s` to switch to Expo Go, or use `npm run start:dev-client` once a dev build is installed.
- **Install warnings:** peer-dependency warnings during `npm install` (react-native-worklets,
  react-reconciler from the test renderer) are expected with SDK 57 and harmless. The audit count
  is explained under Known limitations.

- **Expo Go** can run M1, because every module it uses ships in Expo Go. A development build
  (`expo-dev-client`) is set up for later native modules.
- **Emulator:** the default API address `http://10.0.2.2:8000` reaches the backend on your PC.
  Nothing needs adding to `CORS_ORIGINS`: native apps send no `Origin` header.
- **Physical phone on the same Wi-Fi:**

  ```powershell
  $env:EXPO_PUBLIC_API_URL = "http://<your-PC-LAN-IP>:8000"
  npm start
  ```

  Also run uvicorn with `--host 0.0.0.0` and allow port 8000 through the Windows firewall.
- **Checks:**

  ```powershell
  npm test
  npm run lint
  npm run typecheck
  npx expo-doctor
  ```

## Building an installable APK (preview) and a Play bundle (production)

EAS Build runs in Expo's cloud and needs an Expo account (`npx eas-cli@latest login`). The API
address is set per environment in EAS (never in Git):

```powershell
cd mobile
npx eas-cli@latest login
npx eas-cli@latest init                  # links the project to your Expo account
npx eas-cli@latest env:create --environment preview --name EXPO_PUBLIC_API_URL --value https://<api-domain> --visibility plaintext
npx eas-cli@latest build --platform android --profile preview      # installable .apk for testers
npx eas-cli@latest build --platform android --profile production   # .aab for Google Play
```

- **Profiles** (`mobile/eas.json`):
  - `development`: dev client, APK
  - `preview`: internal distribution, APK
  - `production`: App Bundle
- **Signing keys:** EAS generates and stores the Android upload key. Never commit keystores;
  `*.jks` is git-ignored.
- **Google Play App Signing:** enable it when you create the app in Play Console.

## Android App Links (prepared, not verified)

- **Without App Links:** the app opens from `paviqbiz://` links.
- **With App Links:** `https://<domain>/dashboard` and `https://<domain>/download` open the
  installed app instead of the browser. If the app isn't installed, the website opens as normal.
- **Once the real values exist:**
  1. Build with `APP_LINKS_HOST=<production domain>` (set it as an EAS environment variable).
     This adds the `autoVerify` intent filters.
  2. Get the **real** SHA-256 signing-certificate fingerprint:
     - `npx eas-cli@latest credentials -p android` (the upload key)
     - **and** Play Console → App integrity → App signing key certificate. List both.
  3. Copy `docs/templates/assetlinks.json.template` to `frontend/public/.well-known/assetlinks.json`
     and replace both placeholders with the real package name and fingerprints. Don't add this
     file before the values are real.
  4. Deploy. Check that `https://<domain>/.well-known/assetlinks.json` returns JSON over HTTPS,
     with no redirect.
  5. Verify on a device: `adb shell pm verify-app-links --re-verify com.paviqlabs.paviqbiz`, then
     `adb shell pm get-app-links com.paviqlabs.paviqbiz` should show `verified`.
- **Safety:**
  - A protected link opened while signed out goes to sign-in, then returns to that screen. Only
    the in-app path is remembered, never tokens or query strings.
  - Unknown links show a "This page isn't in the app" screen.
  - Every record is still fetched with the person's own session, so a link can't reveal another
    business's data.

## Website download experience

`/download` (translated into English, Hindi and Marathi) shows three options:

- **Android app:**
  - with no `NEXT_PUBLIC_ANDROID_APP_URL`: a "Coming soon" card that points to the web app, and
    no button that leads nowhere
  - with a Play URL: "Get it on Google Play"
  - with `beta`: "Get the test version", clearly labelled as a test version
- **Use it in your browser:** sign in, or create an account.
- **Add to your home screen:**
  - the browser's own install prompt where it's supported (Chrome/Edge)
  - Safari steps on iPhone and iPad
  - manual steps otherwise
  - it says plainly that PaviqBiz needs the internet

**Layout:**

- On an Android phone with a real app link, the Android card comes first. Otherwise the web app
  comes first.
- On desktop, a QR code appears only when there is a real HTTPS destination: the site's own
  `/download` page when `NEXT_PUBLIC_SITE_URL` is set, otherwise the app listing. There is
  always a text link too.
- Addresses that are localhost, LAN or plain HTTP are ignored (`publicHttpsUrl` in
  `frontend/lib/config.ts`).
- The QR code is drawn on the server as SVG (`qrcode-generator`, MIT, no dependencies).

## Known limitations

- **No offline mode:** a banner shows while offline, requests pause and resume, and saves need a
  connection.
- **Scope:** sales, bills, payments, promises, follow-ups, stock counts, expenses and tasks can be
  created on the phone. Editing, cancelling and voiding stay on the website for now.
- **Dates:** quick choices use the phone's clock converted to India time; "Pick a date" opens
  the Android calendar.
- **Account deletion:** PaviqBiz has no account-deletion feature yet. This matters for Google
  Play's Data safety form; see ANDROID_RELEASE.md.
- **Report column labels** come from the server in English.
- **Translations:** written by the development team; they need native-speaker review.
- **Builds:** no APK or AAB has been produced yet, and nothing is published.
  - `expo export` builds the production JavaScript bundle successfully.
  - A local Gradle build couldn't start in the development sandbox (blocked loopback socket).
  - Use EAS Build, or `npx expo run:android` on a normal Windows shell with the Android SDK.
- **Tooling advisories:** `npm audit` in `mobile/` reports advisories in Expo/Metro build
  tooling (braces, decode-uri-component, node-forge). The only fix offered is a breaking
  `--force`; recheck after the next Expo SDK update.

## Roadmap

| Phase | Scope |
| --- | --- |
| M2 Daily selling ✅ | customer search and add, product search, new sale with GST calculated by the API (`/sales/preview`), full/part payments, invoice and receipt PDFs (open and share) |
| M3 Store operations ✅ | collections (promises, follow-ups, reminders, statements), stock and low-stock, expenses, tasks, purchases (bills via `/purchases/preview`, supplier payments) |
| M4 Business insight ✅ | reports with CSV export, notifications, the assistant (only when available and in the plan) |
| M5 Hardening ✅ (code) | offline banner, calendar dates, localized crash screen, accessibility test, link safety, EAS versioning, release checklist. **Still external:** native-speaker review, real-device testing, EAS builds, Play listing, privacy policy, deletion process |

Offline billing needs its own design (idempotency keys, conflicts, invoice numbering and stock
consistency) before any implementation.
