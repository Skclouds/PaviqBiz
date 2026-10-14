/** Mobile M3: collections, stock, expenses, tasks and purchases. */
import * as Linking from "expo-linking";
import { fireEvent, screen, waitFor } from "expo-router/testing-library";
import { Share } from "react-native";

import { addDays, indiaToday } from "@/lib/format";
import { tokenStore } from "@/lib/token-store";
import { fakeApi } from "@/test/fake-api";
import { openSignedIn as open } from "@/test/render";

jest.mock("expo-linking", () => ({ ...jest.requireActual("expo-linking"), openURL: jest.fn(async () => true) }));

let server: ReturnType<typeof fakeApi>;
const lastCall = (path: string, method = "POST") => server.calls.filter((c) => c.path === path && c.method === method).at(-1);

beforeEach(async () => {
  server = fakeApi();
  global.fetch = server.fetch as unknown as typeof fetch;
  await tokenStore.clear();
  jest.clearAllMocks();
});

describe("More", () => {
  it("lists only the modules the role can use", async () => {
    await open(server, "/more", ["organization:view", "collections:view", "tasks:use", "expenses:create"]);
    expect(await screen.findByText("Collections")).toBeOnTheScreen();
    expect(screen.getByText("Tasks")).toBeOnTheScreen();
    expect(screen.queryByText("Purchases")).toBeNull();
    expect(screen.queryByText("Stock")).toBeNull();
  });
});

describe("collections", () => {
  it("shows who owes money and opens a customer's dues", async () => {
    await open(server, "/collections");
    expect(await screen.findByText("1 customers owe ₹15,000.00 · ₹5,000.00 overdue")).toBeOnTheScreen();
    expect(screen.getByText("12 days late")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("radio", { name: "Broken promises" }));
    expect(await screen.findByText("No customers in this list.")).toBeOnTheScreen();
  });

  it("records a promise and a follow-up; outcomes come from the server", async () => {
    await open(server, "/collections/c1");
    await fireEvent.press(await screen.findByRole("button", { name: "Record a promise to pay" }));
    await fireEvent.press(screen.getByRole("button", { name: "Save promise" }));
    expect(await screen.findByText("Enter the amount received, like 500.")).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("Amount promised"), "5,000");
    await fireEvent.press(screen.getByRole("button", { name: "Save promise" }));
    expect(await screen.findByText("Choose when they'll pay.")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("radio", { name: "In a week" }));
    await fireEvent.press(screen.getByRole("button", { name: "Save promise" }));
    await waitFor(() =>
      expect(lastCall("/customers/c1/promises")?.body).toEqual({ amount: "5000", promised_date: addDays(indiaToday(), 7) }),
    );
    expect(await screen.findAllByText("Promise pending")).not.toHaveLength(0);

    await fireEvent.press(screen.getByRole("button", { name: "Log a follow-up" }));
    await fireEvent.press(screen.getByRole("radio", { name: "Visit" }));
    await fireEvent.changeText(screen.getByLabelText("What happened (optional)"), "Will pay after Diwali");
    await fireEvent.press(screen.getByRole("button", { name: "Save follow-up" }));
    expect(await screen.findByText("Will pay after Diwali")).toBeOnTheScreen();
    expect(lastCall("/customers/c1/followups")?.body).toEqual({ kind: "VISIT", note: "Will pay after Diwali" });
  });

  it("prepares a reminder the person sends themselves", async () => {
    const openURL = jest.mocked(Linking.openURL);
    const share = jest.spyOn(Share, "share").mockResolvedValue({ action: "sharedAction" });
    await open(server, "/collections/c1");
    expect(await screen.findByText(/a gentle reminder/)).toBeOnTheScreen();
    expect(screen.getByText(/doesn't send this/)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("radio", { name: "Firm" }));
    expect(await screen.findByText(/Please pay today/)).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Send on WhatsApp" }));
    expect(openURL).toHaveBeenCalledWith(
      `https://wa.me/919876543210?text=${encodeURIComponent("Ravi ji, Rs 15,000.00 is overdue. Please pay today.")}`,
    );
    await fireEvent.press(screen.getByRole("button", { name: "Share message" }));
    expect(share).toHaveBeenCalledWith({ message: "Ravi ji, Rs 15,000.00 is overdue. Please pay today." });
  });

  it("hides promise and reminder actions from people who can only view", async () => {
    await open(server, "/collections/c1", ["organization:view", "collections:view"]);
    expect(await screen.findByLabelText("Owes: ₹15,000.00")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Record a promise to pay" })).toBeNull();
    expect(screen.queryByText("Payment reminder")).toBeNull();
  });
});

describe("stock", () => {
  it("shows low stock and records a count through the server's ledger", async () => {
    await open(server, "/inventory?status=low");
    expect(await screen.findByText("LED Bulb 9W")).toBeOnTheScreen();
    await fireEvent.press(screen.getByText("LED Bulb 9W"));
    expect(await screen.findByText("40 pcs in stock")).toBeOnTheScreen();
    expect(screen.getByText("Opening stock · 40")).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("radio", { name: "Add" }));
    await fireEvent.changeText(screen.getByLabelText("Quantity"), "12");
    await fireEvent.changeText(screen.getByLabelText("Reason (optional)"), "Delivery from Gupta");
    await fireEvent.press(screen.getByRole("button", { name: "Save stock" }));
    await waitFor(() =>
      expect(lastCall("/inventory/p1/adjust")?.body).toEqual({ mode: "add", quantity: "12", reason: "Delivery from Gupta" }),
    );
    expect(await screen.findByText("52 pcs in stock")).toBeOnTheScreen();
  });

  it("doesn't offer stock updates without permission", async () => {
    await open(server, "/inventory/p1", ["organization:view", "inventory:view", "products:view"]);
    expect(await screen.findByText("40 pcs in stock")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Save stock" })).toBeNull();
  });
});

describe("expenses", () => {
  it("adds an expense; GST is part of the amount", async () => {
    await open(server, "/expenses/new");
    await fireEvent.press(await screen.findByRole("button", { name: "Save expense" }));
    expect(await screen.findByText("Choose a category.")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("radio", { name: "Electricity" }));
    await fireEvent.changeText(screen.getByLabelText("Amount (including GST)"), "1,180");
    await fireEvent.changeText(screen.getByLabelText("GST included in it (optional)"), "eighteen");
    await fireEvent.press(screen.getByRole("button", { name: "Save expense" }));
    expect(await screen.findByText(/Enter GST like 18/)).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("GST included in it (optional)"), "180");
    await fireEvent.press(screen.getByRole("radio", { name: "UPI" }));
    await fireEvent.changeText(screen.getByLabelText("Paid to (optional)"), "MSEDCL");
    await fireEvent.press(screen.getByRole("button", { name: "Save expense" }));
    await waitFor(() =>
      expect(lastCall("/expenses")?.body).toEqual({
        category_id: "cat2",
        amount: "1180",
        gst_amount: "180",
        payment_method: "UPI",
        payee: "MSEDCL",
      }),
    );
  });
});

describe("tasks", () => {
  it("creates a task for tomorrow and marks one done", async () => {
    await open(server, "/tasks");
    expect(await screen.findByText("Call Ravi about dues")).toBeOnTheScreen();
    expect(screen.getByText("Overdue")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Mark done" }));
    await waitFor(() => expect(lastCall("/tasks/t1", "PATCH")?.body).toEqual({ status: "DONE" }));
    expect(await screen.findByText("No open tasks.")).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "New task" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Save task" }));
    expect(await screen.findByText("Write what needs doing.")).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("What needs doing"), "Order sugar");
    await fireEvent.press(screen.getByRole("radio", { name: "Tomorrow" }));
    await fireEvent.press(screen.getByRole("radio", { name: "High" }));
    await fireEvent.press(screen.getByRole("button", { name: "Save task" }));
    await waitFor(() =>
      expect(lastCall("/tasks")?.body).toEqual({
        title: "Order sugar",
        priority: "HIGH",
        due_date: addDays(indiaToday(), 1),
        assignee_id: "u1",
      }),
    );
  });
});

describe("purchases", () => {
  it("records a supplier bill priced by the server, then pays the supplier", async () => {
    await open(server, "/purchases/new");
    await fireEvent.press(await screen.findByRole("button", { name: "Check total" }));
    expect(await screen.findByText("Choose the supplier.")).toBeOnTheScreen();

    await fireEvent.press(screen.getByLabelText(/Supplier: Choose supplier/));
    await fireEvent.press(await screen.findByText("Gupta Wholesale"));
    await fireEvent.changeText(screen.getByLabelText("Supplier's bill number (optional)"), "GW-881");
    await fireEvent.press(screen.getByRole("button", { name: "Add product" }));
    await fireEvent.press(await screen.findByText("LED Bulb 9W"));
    await fireEvent.changeText(screen.getByLabelText("Quantity"), "10");
    await fireEvent.changeText(screen.getByLabelText("Rate before GST"), "60");
    await fireEvent.press(screen.getByRole("button", { name: "Check total" }));
    expect(await screen.findByLabelText("Total: ₹708.00")).toBeOnTheScreen();
    expect(lastCall("/purchases/preview")?.body).toEqual({
      supplier_id: "sup1",
      bill_number: "GW-881",
      items: [{ product_id: "p1", quantity: "10", unit_cost: "60" }],
    });

    await fireEvent.press(screen.getByRole("button", { name: "Save bill · ₹708.00" }));
    expect(await screen.findByText("Purchase P-1")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Pay supplier" }));
    expect((await screen.findByLabelText("Amount received")).props.value).toBe("708.00");
    await fireEvent.press(screen.getByRole("button", { name: "Save payment" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Pay supplier" })).toBeNull());
    expect(lastCall("/purchases/pu1/payments")?.body).toEqual({ amount: "708.00", method: "BANK_TRANSFER" });
  });

  it("shows the plan message when purchases aren't in the business's plan", async () => {
    await open(server, "/purchases/new");
    server.state.planBlocksPurchases = true;
    await fireEvent.press(await screen.findByLabelText(/Supplier: Choose supplier/));
    await fireEvent.press(await screen.findByText("Gupta Wholesale"));
    await fireEvent.press(screen.getByRole("button", { name: "Add item by name" }));
    await fireEvent.changeText(screen.getByLabelText("Item"), "Packing tape");
    await fireEvent.changeText(screen.getByLabelText("Rate before GST"), "25");
    await fireEvent.press(screen.getByRole("button", { name: "Check total" }));
    expect(await screen.findByText(/isn't included in the Starter plan/)).toBeOnTheScreen();
  });
});
