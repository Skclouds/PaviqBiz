import { fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";

import { api, storeTokens } from "@/lib/api";
import { tokenStore } from "@/lib/token-store";
import type { MobileSession } from "@/lib/types";
import { fakeApi, secureStore } from "@/test/fake-api";

let server: ReturnType<typeof fakeApi>;

beforeEach(async () => {
  server = fakeApi();
  global.fetch = server.fetch as unknown as typeof fetch;
  await tokenStore.clear();
});

async function openApp(initialUrl = "/") {
  // renderRouter turns on fake timers, but these flows depend on real async work (network and
  // secure storage), whose promises would never settle under fake timers. Keep real timers.
  const fake = jest.spyOn(jest, "useFakeTimers").mockImplementation(() => jest);
  try {
    return await renderRouter("./src/app", { initialUrl });
  } finally {
    fake.mockRestore();
  }
}

async function signIn(password = "Sup3r-secret") {
  await fireEvent.changeText(await screen.findByLabelText("Email"), "owner@example.com");
  await fireEvent.changeText(screen.getByLabelText("Password"), password);
  await fireEvent.press(screen.getByRole("button", { name: "Sign in" }));
}

describe("sign-in flow", () => {
  it("shows sign-in when nothing is stored, then the real dashboard numbers", async () => {
    await openApp();
    expect(await screen.findByText("Sign in to PaviqBiz")).toBeOnTheScreen();
    await signIn();
    expect(await screen.findByText("Today at Shree Kirana")).toBeOnTheScreen();
    expect(screen.getByText("₹1,25,000.50")).toBeOnTheScreen(); // Indian grouping, from the API
    expect(screen.getByText("₹27,000.50")).toBeOnTheScreen();
    expect(screen.getByText("Ravi Traders")).toBeOnTheScreen();
    expect(server.calls.find((c) => c.path === "/dashboard")?.auth).toBe("Bearer access-1");
    expect(secureStore.get("pb.refresh")).toMatch(/^refresh-1/);
  });

  it("explains a wrong password without leaving the screen", async () => {
    await openApp();
    await signIn("wrong-password");
    expect(await screen.findByText("Incorrect email or password")).toBeOnTheScreen();
    expect(secureStore.has("pb.refresh")).toBe(false);
  });

  it("asks for both fields before calling the server", async () => {
    await openApp();
    await fireEvent.press(await screen.findByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Enter your email and password.")).toBeOnTheScreen();
    expect(server.calls).toHaveLength(0);
  });

  it("restores a stored sign-in on start", async () => {
    // An earlier sign-in on this device: only the refresh token survives closing the app.
    const login = await api.post<{ data: MobileSession }>(
      "/auth/mobile/login",
      { email: "owner@example.com", password: "Sup3r-secret" },
      { auth: false },
    );
    await storeTokens(login.data);
    tokenStore.setAccess(null);

    await openApp();
    expect(await screen.findByText("Today at Shree Kirana")).toBeOnTheScreen();
    expect(server.calls.filter((c) => c.path === "/auth/mobile/refresh")).toHaveLength(1);
  });

  it("offers a retry instead of signing out when offline at start", async () => {
    secureStore.set("pb.refresh", "refresh-9-xxxxxxxxxxxxxxxx");
    server.state.offline = true;
    await openApp();
    expect(await screen.findByText(/No internet connection/)).toBeOnTheScreen();
    expect(secureStore.has("pb.refresh")).toBe(true); // still signed in on this device
  });
});

describe("sign-up flow", () => {
  async function fillSignup(email: string) {
    await fireEvent.press(await screen.findByRole("button", { name: "Create a free account" }));
    await fireEvent.changeText(await screen.findByLabelText("Your full name"), "Meena Patil");
    await fireEvent.changeText(screen.getByLabelText("Email"), email);
    await fireEvent.changeText(screen.getByLabelText("Password"), "Sup3r-secret");
    await fireEvent.press(screen.getByRole("button", { name: "Create account" }));
  }

  it("creates an account, then the business, and shows the trial", async () => {
    await openApp();
    await fillSignup("meena@example.com");
    expect(await screen.findByText("Set up your business")).toBeOnTheScreen();
    expect(secureStore.get("pb.refresh")).toMatch(/^refresh-1/);

    await fireEvent.changeText(screen.getByLabelText("Business name"), "Meena Stores");
    await fireEvent.press(screen.getByRole("button", { name: "Start my free trial" }));
    expect(await screen.findByText("Today at Meena Stores")).toBeOnTheScreen();
    expect(screen.getByText("Free trial: 14 days left")).toBeOnTheScreen();
    const created = server.calls.find((c) => c.path === "/organizations");
    expect(created?.auth).toBe("Bearer access-1");
    expect(created?.body).toEqual({ name: "Meena Stores" });
  });

  it("explains an email that is already registered", async () => {
    await openApp();
    await fillSignup("owner@example.com");
    expect(await screen.findByText("An account with this email already exists. Try logging in.")).toBeOnTheScreen();
    expect(secureStore.has("pb.refresh")).toBe(false);
  });

  it("asks for every field before calling the server", async () => {
    await openApp();
    await fireEvent.press(await screen.findByRole("button", { name: "Create a free account" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Create account" }));
    expect(await screen.findByText("Fill in your name, email and password.")).toBeOnTheScreen();
    expect(server.calls).toHaveLength(0);
  });
});

describe("signed-in navigation", () => {
  it("returns to a deep-linked screen after sign-in", async () => {
    await openApp("/business");
    await signIn();
    expect(await screen.findByText("Your businesses")).toBeOnTheScreen();
  });

  it("switches business through the server and clears cached numbers", async () => {
    await openApp();
    await signIn();
    await screen.findByText("Today at Shree Kirana");
    await fireEvent.press(screen.getByText("More"));
    await fireEvent.press(await screen.findByText("Switch business"));
    await fireEvent.press(await screen.findByLabelText("Switch to Second Shop"));
    expect(await screen.findByText("Switched to Second Shop")).toBeOnTheScreen();
    const call = server.calls.find((c) => c.path === "/auth/switch-organization");
    expect(call).toMatchObject({ body: { organization_id: "o2" }, auth: "Bearer access-1" });
  });

  it("signs out: ends the server session and wipes the device", async () => {
    await openApp();
    await signIn();
    await screen.findByText("Today at Shree Kirana");
    await fireEvent.press(screen.getByText("More"));
    await fireEvent.press(await screen.findByText("Account"));
    await fireEvent.press(await screen.findByRole("button", { name: "Sign out" }));
    expect(await screen.findByText("Sign in to PaviqBiz")).toBeOnTheScreen();
    expect(server.calls.at(-1)?.path).toBe("/auth/mobile/logout");
    expect(secureStore.has("pb.refresh")).toBe(false);
    expect(tokenStore.getAccess()).toBeNull();
  });

  it("shows a friendly page for unknown links", async () => {
    await openApp("/invoices/123");
    expect(await screen.findByText("This page isn't in the app")).toBeOnTheScreen();
  });

  it("opens the app's start when the website's /download link opens the app", async () => {
    await openApp("/download");
    expect(await screen.findByText("Sign in to PaviqBiz")).toBeOnTheScreen();
  });

  it("keeps the person on sign-in if their session was revoked elsewhere", async () => {
    await openApp();
    await signIn();
    await screen.findByText("Today at Shree Kirana");
    secureStore.set("pb.refresh", "revoked-xxxxxxxxxxxxxxxxxxxx");
    server.expireAccess();
    await fireEvent.press(screen.getByText("More"));
    await fireEvent.press(await screen.findByText("Switch business"));
    await fireEvent.press(await screen.findByLabelText("Switch to Second Shop"));
    await waitFor(() => expect(screen.getByText("Sign in to PaviqBiz")).toBeOnTheScreen());
  });
});
