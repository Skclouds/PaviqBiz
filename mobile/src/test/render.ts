import { renderRouter } from "expo-router/testing-library";

import { api, storeTokens } from "@/lib/api";
import type { MobileSession } from "@/lib/types";
import { OWNER_PERMISSIONS, type fakeApi } from "@/test/fake-api";

/**
 * Opens the app at `url` as someone already signed in on this device. Real timers are kept:
 * renderRouter would switch to fake timers, under which the app's real async work (network and
 * secure storage) never settles.
 */
export async function openSignedIn(server: ReturnType<typeof fakeApi>, url: string, permissions = OWNER_PERMISSIONS) {
  server.state.permissions = permissions;
  const login = await api.post<{ data: MobileSession }>(
    "/auth/mobile/login",
    { email: "owner@example.com", password: "Sup3r-secret" },
    { auth: false },
  );
  await storeTokens(login.data);
  const fake = jest.spyOn(jest, "useFakeTimers").mockImplementation(() => jest);
  try {
    return await renderRouter("./src/app", { initialUrl: url });
  } finally {
    fake.mockRestore();
  }
}
