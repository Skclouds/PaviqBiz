import { daysLeft } from "@/components/plan-banner";
import { ApiError, NetworkError, api, refreshSession, setSessionListener, storeTokens } from "@/lib/api";
import { __test__ } from "@/lib/config";
import { addDays, formatBusinessDate, formatINR, indiaToday, monthStart } from "@/lib/format";
import { dictionaries, makeT, type MessageKey } from "@/lib/i18n";
import { emptyPurchaseDraft, purchaseLine, toPurchaseIn, validatePurchase } from "@/lib/purchase-draft";
import { inAppLink } from "@/lib/links";
import { shouldRetry } from "@/lib/query";
import { formatCell } from "@/lib/report-format";
import { periodRange } from "@/lib/report-periods";
import {
  cleanNumber,
  customLine,
  emptyDraft,
  productLine,
  toSaleIn,
  validateDraft,
  type Draft,
} from "@/lib/sale-draft";
import { tokenStore } from "@/lib/token-store";
import { fakeApi, secureStore } from "@/test/fake-api";

let server: ReturnType<typeof fakeApi>;

beforeEach(async () => {
  server = fakeApi();
  global.fetch = server.fetch as unknown as typeof fetch;
  await tokenStore.clear();
  setSessionListener(() => undefined);
});

async function signIn() {
  const result = await api.post<{ data: Parameters<typeof storeTokens>[0] }>(
    "/auth/mobile/login",
    { email: "owner@example.com", password: "Sup3r-secret" },
    { auth: false },
  );
  await storeTokens(result.data);
}

describe("formatINR", () => {
  it.each([
    ["0", "₹0.00"],
    ["999", "₹999.00"],
    ["125000.5", "₹1,25,000.50"],
    ["12345678.99", "₹1,23,45,678.99"],
    ["-2500", "−₹2,500.00"],
  ])("%s → %s", (input, expected) => expect(formatINR(input)).toBe(expected));

  it("formats business dates without time-zone shifts", () => {
    expect(formatBusinessDate("2026-04-01")).toBe("1 Apr 2026");
  });
});

describe("config", () => {
  it("requires HTTPS for release builds and allows the emulator address in development", () => {
    expect(__test__.resolveApiUrl("", true)).toBe("http://10.0.2.2:8000");
    expect(__test__.resolveApiUrl("https://paviqbiz.com/", false)).toBe("https://paviqbiz.com");
    expect(() => __test__.resolveApiUrl("http://paviqbiz.com", false)).toThrow(/https/);
    expect(() => __test__.resolveApiUrl("", false)).toThrow(/not set/);
  });
});

describe("i18n", () => {
  const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  it("has every key, non-empty, with the same placeholders in Hindi and Marathi", () => {
    for (const locale of ["hi", "mr"] as const) {
      for (const key of Object.keys(dictionaries.en) as MessageKey[]) {
        expect(dictionaries[locale][key]?.trim()).toBeTruthy();
        expect(placeholders(dictionaries[locale][key])).toBe(placeholders(dictionaries.en[key]));
      }
    }
    expect(makeT("hi")("home.title", { business: "शॉप" })).toBe("आज शॉप में");
  });
});

describe("api client", () => {
  it("sends the access token as a Bearer header and keeps the refresh token in SecureStore", async () => {
    await signIn();
    expect(secureStore.get("pb.refresh")).toMatch(/^refresh-1/);
    await api.get("/dashboard");
    expect(server.calls.at(-1)).toMatchObject({ path: "/dashboard", auth: "Bearer access-1" });
  });

  it("refreshes once for simultaneous 401s and retries (no token-rotation race)", async () => {
    await signIn();
    server.expireAccess();
    await Promise.all([api.get("/dashboard"), api.get("/dashboard"), api.get("/dashboard")]);
    expect(server.calls.filter((c) => c.path === "/auth/mobile/refresh")).toHaveLength(1);
    expect(tokenStore.getAccess()).toBe("access-2");
  });

  it("signs out locally when the refresh token is refused", async () => {
    await signIn();
    const listener = jest.fn();
    setSessionListener(listener);
    secureStore.set("pb.refresh", "refresh-stolen-xxxxxxxxxxxxxxxx");
    server.expireAccess();
    await expect(api.get("/dashboard")).rejects.toMatchObject({ status: 401 });
    expect(listener).toHaveBeenCalledWith(null);
    expect(secureStore.has("pb.refresh")).toBe(false);
    expect(tokenStore.getAccess()).toBeNull();
  });

  it("turns API errors and lost connections into typed errors", async () => {
    await expect(
      api.post("/auth/mobile/login", { email: "a@b.in", password: "nope" }, { auth: false }),
    ).rejects.toEqual(new ApiError(401, "INVALID_CREDENTIALS", "Incorrect email or password"));
    server.state.offline = true;
    await expect(api.get("/dashboard")).rejects.toBeInstanceOf(NetworkError);
    expect(await refreshSession().catch((e) => e)).toBeDefined();
  });

  it("retries only errors that can go away", () => {
    expect(shouldRetry(0, new ApiError(404, "NOT_FOUND", "x"))).toBe(false);
    expect(shouldRetry(0, new ApiError(403, "PERMISSION_DENIED", "x"))).toBe(false);
    expect(shouldRetry(0, new ApiError(503, "UNAVAILABLE", "x"))).toBe(true);
    expect(shouldRetry(0, new NetworkError("offline"))).toBe(true);
    expect(shouldRetry(2, new NetworkError("offline"))).toBe(false);
  });
});

describe("sale draft", () => {
  const bulb = { id: "p1", name: "Bulb", unit: "pcs", price: "100.00", tax_rate: "18.00" };

  it("accepts Indian and Western grouping, rejects anything else", () => {
    expect(cleanNumber("1,25,000.50", 2)).toBe("125000.50");
    expect(cleanNumber("₹ 1,250", 2)).toBe("1250");
    expect(cleanNumber("2.125", 3)).toBe("2.125");
    expect(cleanNumber("2.125", 2)).toBeNull();
    expect(cleanNumber("-5", 2)).toBeNull();
    expect(cleanNumber("abc", 2)).toBeNull();
  });

  it("builds the SaleIn body without any totals (the server calculates them)", () => {
    const custom = { ...customLine(), description: " Fitting ", unitPrice: "50", taxRate: "" };
    const draft: Draft = {
      ...emptyDraft(),
      customer: { id: "c1", name: "Ravi" },
      lines: [{ ...productLine(bulb), quantity: "2" }, custom],
      payment: "part",
      paymentAmount: "1,000",
      method: "CHEQUE",
      reference: " 004512 ",
    };
    expect(validateDraft(draft)).toEqual([]);
    expect(toSaleIn(draft, { withPayment: true })).toEqual({
      customer_id: "c1",
      items: [
        { product_id: "p1", quantity: "2" },
        { description: "Fitting", quantity: "1", unit_price: "50", tax_rate: "0" },
      ],
      payment: { method: "CHEQUE", amount: "1000", reference: "004512" },
    });
    expect(toSaleIn({ ...draft, payment: "none" }, { withPayment: true })).not.toHaveProperty("payment");
    expect(JSON.stringify(toSaleIn(draft, { withPayment: true }))).not.toMatch(/total|tax_amount/);
  });

  it("lists what must be fixed before asking the server", () => {
    const keys = validateDraft({ ...emptyDraft(), lines: [{ ...customLine(), quantity: "0" }], payment: "part" }).map(
      (e) => e.key,
    );
    expect(keys).toEqual(["sale.errDescription", "sale.errQuantity", "sale.errPrice", "sale.errAmount"]);
  });
});

describe("India dates", () => {
  it("uses India's date even when UTC is still on the previous day", () => {
    expect(indiaToday(new Date("2026-03-31T19:00:00Z"))).toBe("2026-04-01"); // 00:30 IST: new financial year
    expect(indiaToday(new Date("2026-03-31T18:00:00Z"))).toBe("2026-03-31"); // 23:30 IST
    expect(addDays("2026-02-27", 2)).toBe("2026-03-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(monthStart("2026-10-14")).toBe("2026-10-01");
  });
});

describe("purchase draft", () => {
  it("builds the PurchaseIn body without totals; the product's GST applies unless typed", () => {
    const draft = {
      ...emptyPurchaseDraft(),
      supplier: { id: "sup1", name: "Gupta" },
      billNumber: " GW-1 ",
      lines: [
        { ...purchaseLine({ id: "p1", name: "Bulb", tax_rate: "18.00" }), quantity: "10", unitCost: "60" },
        { ...purchaseLine(null), description: "Tape", quantity: "2", unitCost: "25.5", taxRate: "" },
      ],
    };
    expect(validatePurchase(draft)).toEqual([]);
    expect(toPurchaseIn(draft, { withPayment: true })).toEqual({
      supplier_id: "sup1",
      bill_number: "GW-1",
      items: [
        { product_id: "p1", quantity: "10", unit_cost: "60" },
        { description: "Tape", quantity: "2", unit_cost: "25.5", tax_rate: "0" },
      ],
    });
  });

  it("needs a supplier and a rate for every line", () => {
    const keys = validatePurchase({ ...emptyPurchaseDraft(), lines: [purchaseLine({ id: "p1", name: "Bulb", tax_rate: "5" })] }).map(
      (e) => e.key,
    );
    expect(keys).toEqual(["purchase.errSupplier", "sale.errPrice"]);
  });
});

describe("reports and links", () => {
  it("works out India's April–March financial year", () => {
    expect(periodRange("fy", "2026-10-14")).toEqual({ date_from: "2026-04-01", date_to: "2026-10-14" });
    expect(periodRange("last_fy", "2026-10-14")).toEqual({ date_from: "2025-04-01", date_to: "2026-03-31" });
    expect(periodRange("fy", "2027-02-10")).toEqual({ date_from: "2026-04-01", date_to: "2027-02-10" });
    expect(periodRange("last_month", "2026-03-15")).toEqual({ date_from: "2026-02-01", date_to: "2026-02-28" });
    expect(periodRange("week", "2026-10-14")).toEqual({ date_from: "2026-10-08", date_to: "2026-10-14" });
  });

  it("formats report cells without changing their values", () => {
    expect(formatCell("125000.5", "money")).toBe("₹1,25,000.50");
    expect(formatCell("2026-10-01", "month")).toBe("Oct 2026");
    expect(formatCell("2026-10-14", "date")).toBe("14 Oct 2026");
    expect(formatCell("18.00", "percent")).toBe("18.00%");
    expect(formatCell(42, "number")).toBe("42");
    expect(formatCell(null, "money")).toBe("—");
  });

  it("follows only in-app notification links", () => {
    expect(inAppLink("/tasks?task=abc-123")).toBe("/tasks?task=abc-123");
    expect(inAppLink("/inventory?status=low")).toBe("/inventory?status=low");
    expect(inAppLink("https://evil.example/x")).toBeNull();
    expect(inAppLink("//evil.example")).toBeNull();
    expect(inAppLink("//evil")).toBeNull(); // protocol-relative: another host
    expect(inAppLink("javascript:alert(1)")).toBeNull();
    expect(inAppLink(null)).toBeNull();
  });
});

describe("plan banner days left", () => {
  const now = new Date("2026-12-01T10:00:00Z");
  it("counts whole days, rounding up, and never goes below zero", () => {
    expect(daysLeft("2026-12-15T10:00:00Z", now)).toBe(14);
    expect(daysLeft("2026-12-01T20:00:00Z", now)).toBe(1);
    expect(daysLeft("2026-11-30T10:00:00Z", now)).toBe(0);
  });
});
