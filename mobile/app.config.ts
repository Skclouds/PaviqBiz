import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * PaviqBiz Android app (Mobile Phase M1). See docs/MOBILE_APP.md.
 *
 * Build-time settings (never secrets; nothing here is private):
 * - EXPO_PUBLIC_API_URL      PaviqBiz API origin, e.g. https://paviqbiz.com (HTTPS outside dev)
 * - APP_LINKS_HOST           production web domain for verified Android App Links, e.g.
 *                            paviqbiz.com. Unset = no App Links intent filters (safe default).
 */
const PACKAGE = "com.paviqlabs.paviqbiz"; // permanent once published on Google Play
const appLinksHost = (process.env.APP_LINKS_HOST ?? "").trim();
const APP_LINK_PATHS = [
  "/dashboard",
  "/sales",
  "/customers",
  "/collections",
  "/inventory",
  "/expenses",
  "/tasks",
  "/purchases",
  "/download",
];

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "PaviqBiz",
  slug: "paviqbiz",
  version: "0.1.0",
  orientation: "portrait",
  icon: "./assets/icon.png",
  scheme: "paviqbiz",
  userInterfaceStyle: "light",
  // Native app only; the website is the separate Next.js project in frontend/.
  platforms: ["android", "ios"],
  android: {
    package: PACKAGE,
    // versionCode is managed by EAS (eas.json: appVersionSource "remote", autoIncrement).
    adaptiveIcon: {
      foregroundImage: "./assets/android-icon-foreground.png",
      backgroundImage: "./assets/android-icon-background.png",
      monochromeImage: "./assets/android-icon-monochrome.png",
      backgroundColor: "#ffffff",
    },
    // Internet only (plus network-state, added by NetInfo for the offline banner). No camera,
    // location, contacts, SMS or storage permissions.
    permissions: [],
    blockedPermissions: ["android.permission.RECORD_AUDIO"],
    predictiveBackGestureEnabled: false,
    ...(appLinksHost
      ? {
          intentFilters: [
            {
              action: "VIEW",
              autoVerify: true,
              // Same paths as the website, so a shared link opens the matching app screen.
              data: APP_LINK_PATHS.map((pathPrefix) => ({ scheme: "https", host: appLinksHost, pathPrefix })),
              category: ["BROWSABLE", "DEFAULT"],
            },
          ],
        }
      : {}),
  },
  ios: { supportsTablet: true, bundleIdentifier: PACKAGE },
  plugins: [
    "expo-router",
    "expo-secure-store",
    [
      "expo-splash-screen",
      { image: "./assets/splash-icon.png", imageWidth: 180, resizeMode: "contain", backgroundColor: "#ffffff" },
    ],
  ],
  experiments: { typedRoutes: true },
});
