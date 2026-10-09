"use client";

import { useEffect } from "react";

import { listenForInstallPrompt } from "@/features/pwa/install-store";

/** Registers /sw.js (offline notice only) in production builds, and starts listening for the
 * browser's install prompt. Development is left alone so hot reload is never served stale. */
export function ServiceWorkerRegistration() {
  useEffect(() => {
    listenForInstallPrompt();
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {
      // Not fatal: the app works the same without it (only the offline notice is missing).
    });
  }, []);
  return null;
}
