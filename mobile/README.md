# PaviqBiz Android app

Expo SDK 57 + React Native client of the PaviqBiz API. Full guide (architecture, sign-in
design, configuration, builds, App Links): [docs/MOBILE_APP.md](../docs/MOBILE_APP.md).

```bash
npm install
npm start             # Expo Go; "a" opens the Android emulator; API defaults to http://10.0.2.2:8000
npm test
npm run lint
npm run typecheck
```

Routes live in `src/app/` (Expo Router); API client, auth and translations in `src/lib/`.
