/** Mobile M5: offline banner, calendar dates, accessibility names and Hindi/Marathi screens. */
import { onlineManager } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor } from "expo-router/testing-library";
import { Platform } from "react-native";

import { tokenStore } from "@/lib/token-store";
import { fakeApi } from "@/test/fake-api";
import { openSignedIn as open } from "@/test/render";

let server: ReturnType<typeof fakeApi>;

beforeEach(async () => {
  server = fakeApi();
  global.fetch = server.fetch as unknown as typeof fetch;
  await tokenStore.clear();
  onlineManager.setOnline(true);
});

afterEach(() => {
  onlineManager.setOnline(true);
  (globalThis as { __pickDate?: Date }).__pickDate = undefined;
});

describe("connection", () => {
  it("shows a banner while offline and hides it when the connection is back", async () => {
    await open(server, "/dashboard");
    await screen.findByText("Today at Shree Kirana");
    await act(async () => onlineManager.setOnline(false));
    expect(await screen.findByText(/Changes can't be saved until you're back online/)).toBeOnTheScreen();
    await act(async () => onlineManager.setOnline(true));
    await waitFor(() => expect(screen.queryByText(/back online/)).toBeNull());
  });
});

describe("dates", () => {
  it("lets the person pick any date from the calendar (Android)", async () => {
    jest.replaceProperty(Platform, "OS", "android");
    (globalThis as { __pickDate?: Date }).__pickDate = new Date(2026, 10, 20); // 20 Nov 2026
    await open(server, "/tasks/new");
    await fireEvent.changeText(await screen.findByLabelText("What needs doing"), "GST filing with CA");
    await fireEvent.press(screen.getByRole("radio", { name: "Pick a date" }));
    expect(await screen.findByText("20 Nov 2026")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Save task" }));
    await waitFor(() =>
      expect(server.calls.filter((c) => c.path === "/tasks" && c.method === "POST").at(-1)?.body).toMatchObject({
        due_date: "2026-11-20",
      }),
    );
  });
});

/** The text a screen reader would announce for an element. */
function accessibleName(node: { props: Record<string, unknown>; children: unknown[] }): string {
  const label = node.props.accessibilityLabel ?? node.props["aria-label"];
  if (typeof label === "string" && label.trim()) return label;
  const parts: string[] = [];
  const walk = (n: unknown) => {
    if (typeof n === "string") parts.push(n);
    else if (n && typeof n === "object" && "children" in n) (n as { children: unknown[] }).children.forEach(walk);
  };
  node.children.forEach(walk);
  return parts.join(" ").trim();
}

describe("accessibility", () => {
  it.each(["/dashboard", "/sales/new", "/customers/new", "/collections/c1", "/inventory/p1", "/reports", "/assistant", "/more"])(
    "every button and choice on %s has a name a screen reader can read",
    async (url) => {
      await open(server, url);
      await waitFor(() => expect(screen.getAllByRole("button").length).toBeGreaterThan(0));
      for (const role of ["button", "radio"] as const) {
        for (const element of screen.queryAllByRole(role)) {
          expect(accessibleName(element as never)).not.toBe("");
        }
      }
    },
  );
});

describe("languages", () => {
  it.each([
    ["hi", "और", "वसूली", "आज Shree Kirana में"],
    ["mr", "आणखी", "वसुली", "आज Shree Kirana मध्ये"],
  ] as const)("shows %s to an account set to that language", async (locale, moreTab, collections, homeTitle) => {
    server.state.locale = locale;
    await open(server, "/dashboard");
    expect(await screen.findByText(homeTitle)).toBeOnTheScreen();
    await fireEvent.press(screen.getByText(moreTab));
    expect(await screen.findByText(collections)).toBeOnTheScreen();
  });
});
