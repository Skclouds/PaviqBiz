import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests against a running stack (docker compose up), not a dev server:
 *
 *   docker compose up -d --build
 *   npx playwright install chromium     # once
 *   npm run e2e
 *
 * E2E_BASE_URL points at another environment (e.g. staging). Each run signs up a fresh,
 * uniquely named @example.com account (a domain that never receives mail), so it never
 * touches existing businesses.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  // Generous: signup, login, password reset and joining all hash a password on purpose (Argon2),
  // which takes seconds on a busy laptop running Docker plus a browser.
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    locale: "en-IN",
    timezoneId: "Asia/Kolkata",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
});
