import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DownloadView } from "@/features/download/components/download-view";
import { QrCode } from "@/features/download/components/qr-code";
import { resolveDownloadLinks } from "@/features/download/download-links";
import { publicHttpsUrl } from "@/lib/config";

const PLAY = "https://play.google.com/store/apps/details?id=com.paviqlabs.paviqbiz";

afterEach(() => vi.unstubAllGlobals());

function setUserAgent(ua: string) {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(ua);
}

describe("publicHttpsUrl", () => {
  it.each([
    ["", ""],
    ["http://paviqbiz.com", ""],
    ["https://localhost:3000", ""],
    ["https://192.168.1.5", ""],
    ["https://10.0.0.2/app", ""],
    ["not a url", ""],
    ["https://paviqbiz.com/", "https://paviqbiz.com"],
    [PLAY, PLAY],
  ])("%s → %s", (input, expected) => {
    expect(publicHttpsUrl(input)).toBe(expected);
  });
});

describe("resolveDownloadLinks", () => {
  it("offers no Android link or QR code until real addresses are configured", () => {
    const links = resolveDownloadLinks({ siteUrl: "", androidApp: { url: "", channel: "play" } });
    expect(links).toEqual({ android: null, qrTarget: null });
  });

  it("never uses a local or plain-HTTP address", () => {
    const links = resolveDownloadLinks({
      siteUrl: "http://localhost:3000",
      androidApp: { url: "http://example.com/app.apk", channel: "beta" },
    });
    expect(links).toEqual({ android: null, qrTarget: null });
  });

  it("points the QR code at the site's download page, or else the listing", () => {
    expect(
      resolveDownloadLinks({
        siteUrl: "https://paviqbiz.com",
        androidApp: { url: PLAY, channel: "play" },
      }),
    ).toEqual({
      android: { url: PLAY, channel: "play" },
      qrTarget: "https://paviqbiz.com/download",
    });
    expect(
      resolveDownloadLinks({ siteUrl: "", androidApp: { url: PLAY, channel: "play" } }).qrTarget,
    ).toBe(PLAY);
  });
});

describe("DownloadView", () => {
  it("says the Android app is coming soon and keeps the web app first", () => {
    setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64)");
    render(<DownloadView links={{ android: null, qrTarget: null }} qr={null} />);
    expect(screen.getByText("Coming soon")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Google Play/ })).not.toBeInTheDocument();
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings[0]).toBe("Use it in your browser");
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
    // Without a real destination there's no QR code, and no link goes nowhere.
    for (const link of screen.getAllByRole("link")) {
      expect(link.getAttribute("href")).not.toMatch(/^(#|$)|localhost/);
    }
  });

  it("puts the real Play listing first on an Android phone", () => {
    setUserAgent("Mozilla/5.0 (Linux; Android 15; Pixel 9)");
    render(
      <DownloadView
        links={{ android: { url: PLAY, channel: "play" }, qrTarget: null }}
        qr={null}
      />,
    );
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings[0]).toBe("Android app");
    const play = screen.getByRole("link", { name: "Get it on Google Play" });
    expect(play).toHaveAttribute("href", PLAY);
    expect(play).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("labels a test build as a test version", () => {
    setUserAgent("Mozilla/5.0 (Windows NT 10.0)");
    render(
      <DownloadView
        links={{
          android: { url: "https://expo.dev/accounts/x/builds/1", channel: "beta" },
          qrTarget: null,
        }}
        qr={null}
      />,
    );
    expect(screen.getByText("Test version")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Get the test version" })).toBeInTheDocument();
  });

  it("shows the QR panel when there's a destination, with manual install steps", () => {
    setUserAgent("Mozilla/5.0 (Windows NT 10.0)");
    render(
      <DownloadView
        links={{ android: null, qrTarget: "https://paviqbiz.com/download" }}
        qr={<QrCode value="https://paviqbiz.com/download" label="QR code" />}
      />,
    );
    const qr = screen.getByRole("img", { name: "QR code" });
    expect(qr.querySelector("path")?.getAttribute("d")).toMatch(/^M\d+ \d+h1v1h-1z/);
    expect(screen.getByText("Open this page on your phone")).toBeInTheDocument();
    const install = screen.getByRole("heading", { name: "Add to your home screen" }).parentElement!;
    expect(within(install).getByText(/Install app/)).toBeInTheDocument();
    expect(within(install).getByText(/doesn't work offline/)).toBeInTheDocument();
  });
});
