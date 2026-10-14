/** Mobile M4: reports, notifications and the assistant. */
import { fireEvent, screen, waitFor } from "expo-router/testing-library";
import * as Sharing from "expo-sharing";

import { tokenStore } from "@/lib/token-store";
import { fakeApi } from "@/test/fake-api";
import { openSignedIn as open } from "@/test/render";

let server: ReturnType<typeof fakeApi>;
const downloads = (globalThis as unknown as { __pdfDownloads: { url: string; name: string }[] }).__pdfDownloads;
const calls = (path: string) => server.calls.filter((c) => c.path === path);

beforeEach(async () => {
  server = fakeApi();
  global.fetch = server.fetch as unknown as typeof fetch;
  await tokenStore.clear();
  downloads.length = 0;
  jest.clearAllMocks();
});

describe("reports", () => {
  it("shows the server's report as a table and shares it as CSV", async () => {
    await open(server, "/reports");
    expect((await screen.findAllByText("₹1,25,000.50")).length).toBe(2); // row and total
    expect(screen.getByText("Oct 2026")).toBeOnTheScreen();
    expect(screen.getByText("Cancelled sales are not included.")).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("radio", { name: "Sales" }));
    await fireEvent.press(await screen.findByRole("radio", { name: "Customer" }));
    await waitFor(() => expect(server.calls.at(-1)?.path).toBe("/reports/sales"));
    await fireEvent.press(screen.getByRole("radio", { name: "Last financial year" }));
    await screen.findByText("Sales by day");

    await fireEvent.press(screen.getByRole("button", { name: "Share as CSV (Excel)" }));
    await waitFor(() => expect(Sharing.shareAsync).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ mimeType: "text/csv" })));
    expect(downloads[0].url).toMatch(/\/reports\/sales\?date_from=\d{4}-04-01&date_to=\d{4}-03-31&group_by=customer&format=csv$/);
  });

  it("only offers purchase reports to people who can see purchases", async () => {
    await open(server, "/reports", ["organization:view", "reports:view"]);
    await screen.findAllByText("₹1,25,000.50");
    expect(screen.queryByRole("radio", { name: "Purchases" })).toBeNull();
    expect(screen.getByRole("radio", { name: "Customer dues" })).toBeOnTheScreen();
  });
});

describe("notifications", () => {
  it("shows the unread count on Home, opens in-app links only, and marks all read", async () => {
    await open(server, "/dashboard");
    await fireEvent.press(await screen.findByRole("button", { name: "Notifications · 2 new" }));
    await fireEvent.press(await screen.findByText("● 2 products are low on stock"));
    // The server's link /inventory?status=low opens the Stock screen with the low filter.
    expect(await screen.findByText("LED Bulb 9W")).toBeOnTheScreen();
    expect(calls("/notifications/n1/read")).toHaveLength(1);
    expect(server.calls.some((c) => c.path === "/inventory")).toBe(true);
  });

  it("never follows a link that leaves the app", async () => {
    await open(server, "/notifications");
    await fireEvent.press(await screen.findByText("● Reminder: Call Ravi about dues"));
    await waitFor(() => expect(calls("/notifications/n2/read")).toHaveLength(1));
    expect(screen.getByText("Notifications")).toBeOnTheScreen(); // still here
    await fireEvent.press(screen.getByRole("button", { name: "Mark all as read" }));
    await waitFor(() => expect(calls("/notifications/read-all")).toHaveLength(1));
  });
});

describe("assistant", () => {
  it("answers with its sources and changes nothing until Confirm", async () => {
    await open(server, "/assistant");
    expect(await screen.findByText("3 of 200 questions used this month")).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("Ask a question"), "How much did I sell this month?");
    await fireEvent.press(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByText("You sold Rs 1,25,000.50 this month.")).toBeOnTheScreen();
    expect(screen.getByText("Based on: Sales report (1–14 Oct 2026)")).toBeOnTheScreen();

    await fireEvent.changeText(screen.getByLabelText("Ask a question"), "Make a task to call Ravi");
    await fireEvent.press(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByText("Create task: Call Ravi tomorrow")).toBeOnTheScreen();
    expect(calls("/assistant/actions/a1/confirm")).toHaveLength(0); // proposed only
    expect(calls("/assistant/ask").at(-1)?.body).toEqual({ question: "Make a task to call Ravi", conversation_id: "conv1" });

    await fireEvent.press(screen.getByRole("button", { name: "Confirm" }));
    expect(await screen.findByText("Done")).toBeOnTheScreen();
  });

  it("opens a past conversation", async () => {
    await open(server, "/assistant");
    await fireEvent.press(await screen.findByRole("button", { name: "Past conversations" }));
    await fireEvent.press(await screen.findByText("Dues last week"));
    expect(await screen.findByText("Ravi Traders owes the most.")).toBeOnTheScreen();
  });

  it.each([
    ["not_configured", "The assistant isn't switched on for PaviqBiz yet."],
    ["not_in_plan", /isn't included in your plan/],
    ["limit_reached", /used this month's assistant questions/],
  ] as const)("explains when it's unavailable (%s) and offers no question box", async (reason, text) => {
    server.state.assistant = reason;
    await open(server, "/assistant");
    expect(await screen.findByText(text)).toBeOnTheScreen();
    expect(screen.queryByLabelText("Ask a question")).toBeNull();
  });
});
