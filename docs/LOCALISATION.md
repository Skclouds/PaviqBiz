# Languages and the installable app (Phase 18)

## Languages

PaviqBiz can be used in **English, हिन्दी (Hindi) and मराठी (Marathi)**.

| Topic | How it works |
| --- | --- |
| Choosing | Account menu → Language (saved on the account: `PATCH /api/v1/auth/me/preferences`), or the picker on the login/signup pages (this browser only; signup saves it to the new account). The account's choice wins when someone signs in on another device. |
| Where it's stored | `users.locale` (`en` / `hi` / `mr`), mirrored in the `pb_locale` cookie so pages open in the right language straight away. |
| What's translated | App frame and menus, login and signup, dashboard, customers (list and form), sales (list, new/edit sale, sale page, payments, record/void payment), shared pieces (errors, pagination, empty states) and the form validation messages on those screens. |
| Public website | The whole landing page (menu, every section, plan cards, FAQ, footer, the billing animation) is in English, हिन्दी and मराठी, switched with the language picker in the header. Text lives in `lib/i18n/messages/landing-{en,hi,mr}.ts`. Plan names (Starter, Growth, Pro) stay as they are. |
| AI assistant (Phase 20) | The menu item is translated; the assistant replies in the language the person writes in (English, Hindi or Marathi). The assistant screen itself is English. |
| Also translated (Phase 19) | The plan banner (trial or plan ending) and the suspended-business screen. Settings → Plan & billing and the admin console are English. |
| Still English | Products, expenses, tasks, inventory, purchases, suppliers, collections, messages, reports, settings, the customer detail page, messages that come from the server (e.g. "This phone number is in use"), invoices/receipts/statements and customer emails/WhatsApp templates. The language menu says so. |
| Numbers and dates | Amounts are always shown the Indian way with Latin digits (₹1,25,000). Month names follow the language (e.g. "09 अक्टू॰ 2026"), digits stay Latin. |
| Fonts | Noto Sans Devanagari in the app (loaded only when Devanagari text is on screen). PDFs use Lohit Devanagari (Docker image) / Nirmala UI (Windows dev), shaped with HarfBuzz, so names and items typed in Hindi or Marathi print correctly on invoices, receipts and statements. |

**Translation quality:** the Hindi and Marathi text was written for this release in plain,
everyday business language. Have a native speaker review it with real shop owners before
promoting the languages; the dictionaries are plain TypeScript files and easy to edit.

### Adding or changing text

1. Add the English text to `frontend/lib/i18n/messages/en.ts` (nested keys, `{name}` for values,
   `{ one, other }` for counts).
2. Add the same key to `hi.ts` and `mr.ts`. TypeScript fails the build if any key is missing, and
   `lib/i18n/__tests__/i18n.test.tsx` checks nothing is empty and placeholders match.
3. In a component: `const { t } = useT();` then `t("sales.form.saveSale")` or
   `t("dashboard.salesCount", { count })`.
4. In a zod schema (outside React): `msg("errors.customerName")` (or with values,
   `msg("errors.passwordShort", { min: 8 })`); `FormField` translates it when shown.

## Installable app (PWA)

- `app/manifest.ts` + icons in `public/icons/` make PaviqBiz installable: Chrome/Edge/Android show
  an install option (and the account menu has **Install app**); on iPhone/iPad the menu explains
  Safari's Share → Add to Home Screen. Opens at the dashboard, in its own window.
- `public/sw.js` (registered in production builds only) does **one** thing: if a page can't load
  because the device is offline, it shows `public/offline.html`. It caches nothing else (no pages,
  no API responses, no business data).
- **There is no offline mode.** Nothing can be viewed or recorded without a connection, and the
  app says so. Real offline work (local storage, sync, conflict handling) would be a separate,
  tested project.
- Installation needs HTTPS in production (localhost works for testing).
