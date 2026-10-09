import { afterEach, describe, expect, it, vi } from "vitest";

describe("install state", () => {
  afterEach(() => {
    vi.resetModules();
    vi.unstubAllGlobals();
  });

  it("offers the browser prompt once it fires, and reports the choice", async () => {
    const store = await import("@/features/pwa/install-store");
    store.listenForInstallPrompt();
    expect(store.installState()).toBe("unavailable");

    const event = Object.assign(new Event("beforeinstallprompt"), {
      prompt: vi.fn().mockResolvedValue(undefined),
      userChoice: Promise.resolve({ outcome: "accepted" as const }),
    });
    window.dispatchEvent(event);
    expect(store.installState()).toBe("prompt");
    await expect(store.promptInstall()).resolves.toBe(true);
    expect(event.prompt).toHaveBeenCalled();
    expect(store.installState()).toBe("unavailable"); // the prompt can be used once
  });

  it("shows iPhone steps on iOS, and nothing once installed", async () => {
    vi.stubGlobal("navigator", {
      ...navigator,
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)",
    });
    const store = await import("@/features/pwa/install-store");
    expect(store.installState()).toBe("ios");
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    expect(store.installState()).toBe("installed");
  });
});
