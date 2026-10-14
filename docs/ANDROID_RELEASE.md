# Android release checklist (Mobile M5)

What must happen before the PaviqBiz Android app reaches customers, and who does it. The app
code is ready for a first internal build; nothing has been built on EAS, uploaded to Google Play
or published yet. Check Google Play's current policies on the day of release: they change,
and this list is not legal advice.

## 1. Decisions and accounts (PaviqLabs)

| # | Item | Notes |
| --- | --- | --- |
| 1 | Confirm the package ID **`com.paviqlabs.paviqbiz`** | Permanent after the first Play upload (`mobile/app.config.ts`) |
| 2 | Production domain and HTTPS API address | Set as the EAS environment variable `EXPO_PUBLIC_API_URL` (release builds refuse plain HTTP) |
| 3 | Expo account and `npx eas-cli@latest init` | Links `mobile/` to the account; EAS stores the upload key |
| 4 | Google Play developer account (organisation) | Identity and payment verification can take days |
| 5 | Privacy policy at a public URL | Required by Play. It must describe what the app actually does (section 4). Also needed for the website (see PROJECT_HANDOFF launch checklist) |
| 6 | Account and data deletion | PaviqBiz has **no account-deletion feature yet**. The app doesn't let people create accounts (signup is on the website), but the Data safety form asks how people can request deletion. Decide the process (for example, an email request to support, honouring legal record-keeping for GST invoices) and publish it before release. Building in-app deletion is a separate feature to design |

## 2. Build and test (Dev)

```powershell
cd mobile
npm ci
npm test
npm run lint
npm run typecheck
npx expo-doctor
npx eas-cli@latest env:create --environment preview --name EXPO_PUBLIC_API_URL --value https://<api-domain> --visibility plaintext
npx eas-cli@latest build --platform android --profile preview
```

Install the preview APK on real phones and run the manual checks in section 5. Then build the
production bundle:

```powershell
npx eas-cli@latest env:create --environment production --name EXPO_PUBLIC_API_URL --value https://<api-domain> --visibility plaintext
npx eas-cli@latest build --platform android --profile production
```

- **Version codes** are managed by EAS (`appVersionSource: "remote"`, and production builds
  `autoIncrement`), so two uploads never share a number. Bump the user-visible `version` in
  `app.config.ts` for each release (0.1.0 → 0.2.0 …).
- **Upload:** upload the `.aab` to an internal testing track first:
  `npx eas-cli@latest submit --platform android`, or upload it in Play Console. This needs a
  Play service-account key, which is never committed.
- **Rollout:** use a staged rollout in Play Console (for example 10% → 50% → 100%) and watch the
  Android vitals.

## 3. Store listing (PaviqLabs)

Only true statements, the same rule as the website:

- **Name and short description:** "PaviqBiz: billing, dues and stock for Indian businesses" (or
  similar).
- **Screenshots:** from a real test business with sample data. Don't show real customers'
  names or numbers.
- **Don't claim:** offline billing, features still on the website only (editing or cancelling
  sales, e-invoicing, GST filing), or that Hindi/Marathi are professionally reviewed until they
  are.
- **The AI assistant:** mention it only if it's switched on in production, and say it depends
  on the plan.
- **Category:** Business. Contact: the PaviqLabs support email and phone.

## 4. Data safety form: what the app actually does

Verify against the release build. These answers follow from the code in `mobile/` and the API.

| Question | Answer from the code |
| --- | --- |
| Data collected | **Personal info:** name and email (the account). **Financial info:** the business's sales, payments, purchases and expenses, plus customer and supplier names, phones, GSTINs and addresses entered by the business. **App activity:** what people record in the app |
| Shared with third parties | The app itself sends data only to the PaviqBiz API. The server may send data to providers the business turns on: WhatsApp (Meta) and email (SMTP) messages, Razorpay for plan payments, and Anthropic for assistant questions. Declare these as the privacy policy describes them |
| Encrypted in transit | Yes. Release builds require HTTPS |
| Stored on the device | The sign-in refresh token (Android Keystore-backed SecureStore, excluded from backup) and invoices, receipts, statements or CSVs the person opens (private cache, deleted on sign-out). No business records are stored for offline use |
| Ads, analytics, crash reporting SDKs | None in the app |
| Location, contacts, camera, microphone, files, SMS | Not used. The only Android permissions are internet and network-state |
| Data deletion | See section 1, item 6 |

## 5. Manual checks on real phones (QA)

Test on at least one low-end Android phone (2–3 GB RAM, Android 10–11) and one recent phone,
on both Wi-Fi and mobile data.

- **Sign-in:**
  - wrong password message
  - sign in, close the app and reopen it (still signed in)
  - sign out (back to sign-in; reopening doesn't show the previous person's data)
  - change the password on the web (the app's session is revoked, so its next request asks the
    person to sign in again)
- **Businesses:** switch business and confirm the numbers change. A staff account must not see
  owner-only buttons (cost prices, purchases, stock updates where not allowed).
- **Selling:**
  - a sale with a counter payment
  - a part-paid sale, then recording the rest
  - an inter-state customer (IGST)
  - opening and sharing the invoice and receipt (WhatsApp, Drive)
- **Store operations:**
  - a promise to pay, a follow-up, the WhatsApp reminder (opens WhatsApp with the text)
  - the statement PDF
  - a stock count, an expense, a task with a calendar date
  - a purchase bill and a supplier payment
- **Insight:** each report, the CSV opening in Sheets or Excel, notifications opening the right
  screen, and the assistant (on and off states).
- **Network:**
  - airplane mode shows the offline banner, with a clear message on every screen
  - a weak connection while saving says "couldn't confirm" rather than saving twice
  - coming back online refreshes the data
- **Accessibility:**
  - TalkBack reads every button and choice
  - the largest system font size still fits without cut-off buttons
  - one-handed use on a 6" screen
- **Languages:** switch the account to Hindi, then Marathi, on the website. The app follows after
  sign-in again.
- **Links (after App Links are verified):** tapping an `https://<domain>/sales/…` link opens the
  app. Signed out, it opens sign-in and then the sale.

## 6. App Links (Dev, after the first production build)

See `docs/MOBILE_APP.md` → "Android App Links": set `APP_LINKS_HOST`, publish
`frontend/public/.well-known/assetlinks.json` from `docs/templates/` with the **real** SHA-256
fingerprints (upload key and Play app-signing key), deploy, and verify with
`adb shell pm get-app-links com.paviqlabs.paviqbiz`.

## 7. After launch

- Set `NEXT_PUBLIC_ANDROID_APP_URL` (the real Play listing) on the website build. The `/download`
  page then shows "Get it on Google Play" instead of "Coming soon".
- **Watch:** Play Console Android vitals (crashes, ANRs) and reviews. Error reporting such as
  Sentry isn't in the app; add it only with a privacy-policy update.
- **Native-speaker review:** collect feedback on the Hindi and Marathi wording.
