"use client";

import { useSyncExternalStore } from "react";

/**
 * Emailed links carry their single-use token in the URL fragment (#token=…), which browsers never
 * send to servers, proxies or analytics. The first read removes it from the address bar (so it
 * isn't left in history or shared by accident) and remembers it for this page, so repeated reads
 * (re-renders, React's development double-calls) all see the same token.
 */
let cache: { path: string; token: string | null } | null = null;

export function readLinkToken(): string | null {
  if (typeof window === "undefined") return null;
  const path = window.location.pathname;
  if (cache?.path !== path) {
    const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
    cache = { path, token };
    if (token) window.history.replaceState(null, "", path + window.location.search);
  }
  return cache.token;
}

const noSubscribe = () => () => {};

/** The page's link token: `undefined` while rendering on the server, then the token or null. */
export function useLinkToken(): string | null | undefined {
  return useSyncExternalStore(noSubscribe, readLinkToken, () => undefined);
}

/** Tests only. */
export function resetLinkTokenCache(): void {
  cache = null;
}
