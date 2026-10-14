/** Mobile M2: customers, a new sale priced by the server, payments, invoice and receipt PDFs. */
import * as IntentLauncher from "expo-intent-launcher";
import { fireEvent, screen, waitFor, within } from "expo-router/testing-library";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";

import { tokenStore } from "@/lib/token-store";
import { fakeApi } from "@/test/fake-api";
import { openSignedIn as open } from "@/test/render";

let server: ReturnType<typeof fakeApi>;
const downloads = (globalThis as unknown as { __pdfDownloads: { url: string; headers: Record<string, string>; name: string }[] })
  .__pdfDownloads;

beforeEach(async () => {
  server = fakeApi();
  global.fetch = server.fetch as unknown as typeof fetch;
  await tokenStore.clear();
  downloads.length = 0;
  jest.clearAllMocks();
});

function openSignedIn(url: string, permissions?: string[]) {
  return open(server, url, permissions);
}

async function addBulbAndCheck() {
  await fireEvent.press(await screen.findByRole("button", { name: "Add product" }));
  await fireEvent.press(await screen.findByText("LED Bulb 9W"));
  await fireEvent.changeText(screen.getByLabelText("Quantity"), "3");
  await fireEvent.press(screen.getByRole("button", { name: "Check total" }));
  await screen.findByText("Total from PaviqBiz");
}

describe("new sale", () => {
  it("shows the total and GST worked out by the server, then saves with a counter payment", async () => {
    await openSignedIn("/sales/new");
    await addBulbAndCheck();

    const preview = server.calls.find((c) => c.path === "/sales/preview");
    expect(preview?.body).toEqual({ customer_id: null, items: [{ product_id: "p1", quantity: "3" }] });
    expect(screen.getByLabelText("CGST: ₹27.00")).toBeOnTheScreen();
    expect(screen.getByLabelText("SGST: ₹27.00")).toBeOnTheScreen();
    expect(screen.getByLabelText("Total: ₹354.00")).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("radio", { name: "UPI" }));
    await fireEvent.changeText(screen.getByLabelText("Reference (UPI ref, cheque no.)"), "UPI-778899");
    await fireEvent.press(screen.getByRole("button", { name: "Save sale · ₹354.00" }));

    expect(await screen.findByText("Sale S-1")).toBeOnTheScreen();
    const saved = server.calls.find((c) => c.path === "/sales" && c.method === "POST");
    // "Full" sends no amount: the server takes the exact total it calculated.
    expect(saved?.body).toEqual({
      customer_id: null,
      items: [{ product_id: "p1", quantity: "3" }],
      payment: { method: "UPI", reference: "UPI-778899" },
    });
    expect(screen.getByLabelText("Balance due: ₹0.00")).toBeOnTheScreen();
  });

  it("asks to check the total again after the sale changes", async () => {
    await openSignedIn("/sales/new");
    await addBulbAndCheck();
    await fireEvent.changeText(screen.getByLabelText("Quantity"), "5");
    expect(screen.getByText(/The sale changed/)).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: /Save sale/ })).toBeNull();
  });

  it("checks the person's input before calling the server", async () => {
    await openSignedIn("/sales/new");
    await fireEvent.press(await screen.findByRole("button", { name: "Check total" }));
    expect(await screen.findByText("Add at least one item.")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Add item by name" }));
    await fireEvent.changeText(screen.getByLabelText("Quantity"), "abc");
    await fireEvent.press(screen.getByRole("button", { name: "Check total" }));
    expect(await screen.findByText("Enter what you're selling.")).toBeOnTheScreen();
    expect(screen.getByText("Enter a quantity, like 1 or 2.5.")).toBeOnTheScreen();
    expect(screen.getByText("Enter a price, like 120 or 120.50.")).toBeOnTheScreen();
    expect(server.calls.some((c) => c.path === "/sales/preview")).toBe(false);
  });

  it("warns instead of retrying when the connection drops while saving", async () => {
    await openSignedIn("/sales/new");
    await addBulbAndCheck();
    server.state.failSave = true;
    await fireEvent.press(screen.getByRole("button", { name: "Save sale · ₹354.00" }));
    expect(await screen.findByText(/couldn't confirm the sale was saved/)).toBeOnTheScreen();
    expect(server.calls.filter((c) => c.path === "/sales" && c.method === "POST")).toHaveLength(1);
  });
});

describe("customers", () => {
  it("adds a customer, shows server validation, then starts a sale for them", async () => {
    await openSignedIn("/customers/new");
    await fireEvent.press(await screen.findByRole("button", { name: "Save customer" }));
    expect(await screen.findByText("Enter the customer's name.")).toBeOnTheScreen();

    await fireEvent.changeText(screen.getByLabelText("Name"), "Asha Stores");
    await fireEvent.changeText(screen.getByLabelText("Mobile number (Optional)"), "98765 43210");
    await fireEvent.press(screen.getByRole("button", { name: "Save customer" }));
    expect(await screen.findByText("Ravi Traders already uses this phone number")).toBeOnTheScreen();

    await fireEvent.changeText(screen.getByLabelText("Mobile number (Optional)"), "9123456789");
    await fireEvent.press(screen.getByRole("button", { name: "Save customer" }));
    expect(await screen.findByRole("header", { name: "Asha Stores" })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "New sale for Asha Stores" }));
    expect(await screen.findByLabelText(/Customer: Asha Stores/)).toBeOnTheScreen();
  });

  it("searches the list", async () => {
    await openSignedIn("/customers");
    expect(await screen.findByText("Ravi Traders")).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("Search name, phone or email"), "zzz");
    expect(await screen.findByText("No customers match.")).toBeOnTheScreen();
  });

  it("shows a friendly message for a customer that isn't in this business", async () => {
    await openSignedIn("/customers/someone-else");
    expect(await screen.findByText("Customer not found")).toBeOnTheScreen();
  });
});

describe("payments and PDFs", () => {
  // The test preset simulates iOS; PaviqBiz ships on Android, where PDFs open in a viewer app.
  beforeEach(() => {
    jest.replaceProperty(Platform, "OS", "android");
  });

  async function partPaidSale() {
    await openSignedIn("/sales/new");
    await addBulbAndCheck();
    await fireEvent.press(screen.getByRole("radio", { name: "Part" }));
    await fireEvent.changeText(screen.getByLabelText("Amount received"), "100");
    await fireEvent.press(screen.getByRole("button", { name: "Save sale · ₹354.00" }));
    await screen.findByText("Sale S-1");
  }

  it("records the rest of the payment; the server rejects too much", async () => {
    await partPaidSale();
    await fireEvent.press(screen.getByRole("button", { name: "Record payment" }));
    const amount = await screen.findByLabelText("Amount received");
    expect(amount.props.value).toBe("254.00"); // starts with the balance the server reported

    await fireEvent.changeText(amount, "500");
    await fireEvent.press(screen.getByRole("button", { name: "Save payment" }));
    expect(await screen.findByText("That's more than the ₹254.00 still due")).toBeOnTheScreen();

    await fireEvent.changeText(screen.getByLabelText("Amount received"), "254");
    await fireEvent.press(screen.getByRole("button", { name: "Save payment" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Record payment" })).toBeNull());
    expect(screen.getByLabelText("Balance due: ₹0.00")).toBeOnTheScreen();
  });

  it("downloads the invoice with the session and opens or shares it", async () => {
    await partPaidSale();
    await fireEvent.press(screen.getByRole("button", { name: "Open invoice" }));
    await waitFor(() => expect(IntentLauncher.startActivityAsync).toHaveBeenCalled());
    expect(downloads[0]).toMatchObject({
      url: expect.stringMatching(/\/api\/v1\/sales\/s1\/invoice\.pdf\?download=true$/),
      headers: { Authorization: `Bearer ${tokenStore.getAccess()}` }, // the current session token
      name: "Invoice-INV-0001.pdf",
    });
    expect(IntentLauncher.startActivityAsync).toHaveBeenCalledWith(
      "android.intent.action.VIEW",
      expect.objectContaining({ data: "content://paviqbiz/pb-docs/Invoice-INV-0001.pdf", type: "application/pdf" }),
    );

    const receiptCard = screen.getByRole("button", { name: "Share receipt" });
    await fireEvent.press(receiptCard);
    await waitFor(() => expect(Sharing.shareAsync).toHaveBeenCalled());
    expect(downloads[1].url).toMatch(/\/payments\/pay-1\/receipt\.pdf/);
  });

  it("refreshes an expired session once, or explains when the PDF can't be fetched", async () => {
    await partPaidSale();
    const refreshes = () => server.calls.filter((c) => c.path === "/auth/mobile/refresh").length;
    const before = refreshes();
    (globalThis as { __pdfFail?: number }).__pdfFail = 1;
    await fireEvent.press(screen.getByRole("button", { name: "Share invoice" }));
    await waitFor(() => expect(Sharing.shareAsync).toHaveBeenCalled());
    expect(refreshes() - before).toBe(1);

    (globalThis as { __pdfFail?: number }).__pdfFail = 2;
    await fireEvent.press(screen.getByRole("button", { name: "Share invoice" }));
    expect(await screen.findByText(/Couldn't get the PDF/)).toBeOnTheScreen();
  });
});

describe("permissions", () => {
  it("hides selling actions the person's role doesn't allow (the API refuses them anyway)", async () => {
    await openSignedIn("/sales", ["organization:view", "sales:view", "customers:view"]);
    await screen.findByText(/No sales yet/);
    expect(screen.queryByRole("button", { name: "New sale" })).toBeNull();
    await fireEvent.press(screen.getByText("Customers"));
    const list = await screen.findByText("Ravi Traders");
    expect(within(list.parent!.parent!).queryByRole("button", { name: "Add customer" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add customer" })).toBeNull();
  });
});
