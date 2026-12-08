/**
 * A tiny in-test stand-in for the PaviqBiz API (only used by tests). It follows the real
 * contract: tokens in the body, Bearer access, refresh rotation with reuse detection.
 */
import type {
  ActiveOrganization,
  Customer,
  Dashboard,
  MobileSession,
  Payment,
  Product,
  Purchase,
  Sale,
  SalePreview,
  Session,
  StockItem,
  Task,
} from "@/lib/types";

export const secureStore = (globalThis as unknown as { __secureStore: Map<string, string> })
  .__secureStore;

export const OWNER_PERMISSIONS = [
  "organization:view",
  "customers:view",
  "customers:create",
  "products:view",
  "sales:view",
  "sales:create",
  "payments:view",
  "payments:create",
  "collections:view",
  "collections:manage",
  "inventory:view",
  "inventory:receive",
  "expenses:create",
  "tasks:use",
  "purchases:view",
  "purchases:manage",
  "reports:view",
  "assistant:use",
];

export const PRODUCTS: Product[] = [
  { id: "p1", name: "LED Bulb 9W", kind: "PRODUCT", sku: "B9", unit: "pcs", price: "100.00", tax_rate: "18.00",
    track_stock: true, stock_quantity: "40", is_out_of_stock: false },
  { id: "p2", name: "Wiring labour", kind: "SERVICE", sku: null, unit: "hr", price: "350.00", tax_rate: "18.00",
    track_stock: false, stock_quantity: "0", is_out_of_stock: false },
]; // prettier-ignore

export const PREVIEW: SalePreview = {
  supply_type: "INTRA", state_tax_name: "SGST", place_of_supply_label: "Maharashtra (27)",
  subtotal: "300.00", discount_total: "0.00", tax_total: "54.00", cgst_total: "27.00", sgst_total: "27.00",
  igst_total: "0.00", total: "354.00",
  items: [{ product_id: "p1", description: "LED Bulb 9W", unit: "pcs", quantity: "3", unit_price: "100.00",
    discount: "0.00", tax_rate: "18.00", taxable_amount: "300.00", tax_amount: "54.00", total: "354.00" }],
}; // prettier-ignore

export const SESSION: Session = {
  user: { id: "u1", email: "owner@example.com", full_name: "Asha", email_verified: true, locale: "en" },
  organization: {
    id: "o1",
    name: "Shree Kirana",
    role: "OWNER",
    permissions: OWNER_PERMISSIONS,
    suspended: false,
    suspension_reason: null,
  },
  memberships: [
    { organization_id: "o1", organization_name: "Shree Kirana", role: "OWNER" },
    { organization_id: "o2", organization_name: "Second Shop", role: "STAFF" },
  ],
};

export const DASHBOARD: Dashboard = {
  period: { key: "month", label: "This month", date_from: "2026-10-01", date_to: "2026-10-13" },
  sales: { total: "125000.50", count: 42, previous_total: "0.00" },
  payments: { received: "98000.00", count: 30, previous_received: "0.00" },
  expenses: { total: "12000.00", count: 8, previous_total: "0.00" },
  dues: {
    outstanding: "27000.50",
    overdue: "5000.00",
    overdue_count: 2,
    top_customers: [{ customer_id: "c1", name: "Ravi Traders", outstanding: "15000.00" }],
  },
  inventory: { tracked: 10, low_stock: 2, out_of_stock: 1 },
};

interface Call {
  method: string;
  path: string;
  auth: string | null;
  body: unknown;
}

export function fakeApi() {
  let counter = 0;
  let access = "";
  let refresh = "";
  const used = new Set<string>();
  let organization: ActiveOrganization | null = SESSION.organization!;
  const calls: Call[] = [];
  const state = {
    offline: false,
    password: "Sup3r-secret",
    permissions: OWNER_PERMISSIONS,
    failSave: false,
    planBlocksPurchases: false,
    assistant: "ok" as "ok" | "not_configured" | "not_in_plan" | "limit_reached",
    locale: "en" as "en" | "hi" | "mr",
  };
  const customers: Customer[] = [
    { id: "c1", name: "Ravi Traders", phone: "+919876543210", email: null, gstin: null, address: null,
      city: "Pune", state: "Maharashtra", is_archived: false },
  ]; // prettier-ignore
  const sales: Sale[] = [];
  const stock: StockItem[] = [{ ...PRODUCTS[0], reorder_level: "50", is_low_stock: true }];
  const tasks: Task[] = [
    { id: "t1", title: "Call Ravi about dues", description: null, status: "TODO", priority: "HIGH", due_date: "2026-10-10",
      is_overdue: true, assignee: { id: "u1", full_name: "Asha" }, customer: null, can_edit: true },
  ]; // prettier-ignore
  const purchases: Purchase[] = [];
  const expenses: object[] = [];
  const promises: object[] = [];
  const followups: object[] = [];
  const notifications = [
    { id: "n1", kind: "LOW_STOCK", title: "2 products are low on stock", body: "LED Bulb 9W", link: "/inventory?status=low",
      is_read: false, created_at: "2026-10-14T03:30:00Z" },
    { id: "n2", kind: "TASK_REMINDER", title: "Reminder: Call Ravi about dues", body: null, link: "https://evil.example/x",
      is_read: false, created_at: "2026-10-13T03:30:00Z" },
  ]; // prettier-ignore
  const actions: Record<string, { id: string; kind: "CREATE_TASK"; summary: string; status: string; error: string | null }> = {};

  const currentSession = (): Session => ({
    ...SESSION,
    user: { ...SESSION.user, locale: state.locale },
    organization: organization ? { ...organization, permissions: state.permissions } : null,
    memberships: organization ? SESSION.memberships : [],
  });

  const issue = (): MobileSession => {
    counter += 1;
    access = `access-${counter}`;
    refresh = `refresh-${counter}-xxxxxxxxxxxxxxxx`;
    return {
      session: currentSession(),
      tokens: {
        access_token: access,
        access_expires_at: "2026-10-13T10:15:00Z",
        refresh_token: refresh,
        refresh_expires_at: "2026-11-12T10:00:00Z",
        token_type: "Bearer",
      },
    };
  };

  const json = (status: number, body: unknown) =>
    ({ status, ok: status < 400, text: async () => JSON.stringify(body) }) as Response;
  const error = (status: number, code: string, message: string) => json(status, { error: { code, message } });

  const fetchImpl = jest.fn(async (input: string, init: RequestInit = {}) => {
    if (state.offline) throw new TypeError("Network request failed");
    const path = input.replace(/^.*\/api\/v1/, "").split("?")[0];
    const headers = (init.headers ?? {}) as Record<string, string>;
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    const call: Call = { method: init.method ?? "GET", path, auth: headers.Authorization ?? null, body };
    calls.push(call);
    const authed = call.auth === `Bearer ${access}` && access !== "";

    if (path === "/auth/mobile/login") {
      if (body.password !== state.password) return error(401, "INVALID_CREDENTIALS", "Incorrect email or password");
      return json(200, { data: issue() });
    }
    if (path === "/auth/mobile/signup") {
      if (body.email === SESSION.user.email) {
        return error(409, "EMAIL_ALREADY_REGISTERED", "An account with this email already exists. Try logging in.");
      }
      organization = null; // a new account has no business yet
      return json(201, { data: issue() });
    }
    if (path === "/auth/mobile/refresh") {
      if (used.has(body.refresh_token) || body.refresh_token !== refresh) {
        access = "";
        refresh = "";
        return error(401, "SESSION_EXPIRED", "Your session has expired. Please log in again.");
      }
      used.add(body.refresh_token);
      return json(200, { data: issue() });
    }
    if (path === "/auth/mobile/logout") {
      access = "";
      refresh = "";
      return json(200, { data: null });
    }
    if (!authed) return error(401, "NOT_AUTHENTICATED", "Authentication required");
    if (path === "/auth/me") return json(200, { data: currentSession() });
    if (path === "/organizations" && call.method === "POST") {
      organization = {
        id: "o9", name: body.name, role: "OWNER", permissions: OWNER_PERMISSIONS, suspended: false,
        suspension_reason: null,
        subscription: { plan_code: "GROWTH", plan_name: "Growth", status: "TRIALING", features: [],
          trial_ends_at: new Date(Date.now() + 14 * 24 * 3600 * 1000).toISOString(),
          current_period_end: null, grace_ends_at: null, renewal_paid: false },
      }; // prettier-ignore
      return json(201, { data: { id: "o9", name: body.name } });
    }
    if (path === "/dashboard") return json(200, { data: DASHBOARD });
    const query = new URLSearchParams(input.split("?")[1] ?? "");
    const page = <T,>(data: T[]) => json(200, { data, pagination: { page: 1, page_size: 20, total: data.length, total_pages: 1 } });
    const q = (query.get("q") ?? "").toLowerCase();

    if (path === "/customers" && call.method === "GET") return page(customers.filter((c) => c.name.toLowerCase().includes(q)));
    if (path === "/customers" && call.method === "POST") {
      if (!state.permissions.includes("customers:create")) return error(403, "PERMISSION_DENIED", "Not allowed");
      const digits = String(body.phone ?? "").replace(/\D/g, "").slice(-10);
      if (digits && customers.some((c) => c.phone?.endsWith(digits))) {
        return json(409, { error: { code: "PHONE_IN_USE", message: "Another customer already uses this phone number",
          details: [{ field: "phone", message: "Ravi Traders already uses this phone number" }] } }); // prettier-ignore
      }
      const created: Customer = { id: `c${customers.length + 1}`, name: body.name, phone: body.phone ?? null, email: null,
        gstin: null, address: null, city: body.city ?? null, state: null, is_archived: false }; // prettier-ignore
      customers.push(created);
      return json(201, { data: created });
    }
    const customerMatch = /^\/customers\/([\w-]+)$/.exec(path);
    if (customerMatch) {
      const found = customers.find((c) => c.id === customerMatch[1]);
      return found ? json(200, { data: found }) : error(404, "NOT_FOUND", "Customer not found");
    }
    if (path === "/products") return page(PRODUCTS.filter((p) => p.name.toLowerCase().includes(q)));
    if (path === "/sales/preview") return json(200, { data: PREVIEW });
    if (path === "/sales/summary") {
      const mine = sales.filter((x) => x.customer?.id === query.get("customer_id"));
      return json(200, { data: { count: mine.length, total_sales: mine.length ? "354.00" : "0.00", amount_paid: "0.00",
        outstanding: mine.length ? mine[mine.length - 1].balance_due : "0.00" } }); // prettier-ignore
    }
    if (path === "/sales" && call.method === "GET") {
      const customerId = query.get("customer_id");
      return page(sales.filter((x) => !customerId || x.customer?.id === customerId));
    }
    if (path === "/sales" && call.method === "POST") {
      if (state.failSave) throw new TypeError("Network request failed");
      const customer = customers.find((c) => c.id === body.customer_id) ?? null;
      const paid = body.payment ? body.payment.amount ?? PREVIEW.total : "0.00";
      const payments: Payment[] = body.payment
        ? [{ id: "pay-1", sale_id: "s1", payment_date: "2026-10-13", amount: paid, method: body.payment.method,
            reference: body.payment.reference ?? null, is_voided: false }] // prettier-ignore
        : [];
      const due = paid === PREVIEW.total ? "0.00" : paid === "0.00" ? PREVIEW.total : "254.00";
      const sale: Sale = { ...PREVIEW, id: `s${sales.length + 1}`, display_number: `S-${sales.length + 1}`,
        invoice_number: `INV-000${sales.length + 1}`, customer: customer && { id: customer.id, name: customer.name, phone: customer.phone },
        sale_date: "2026-10-13", due_date: null, status: "COMPLETED", payment_status: due === "0.00" ? "PAID" : paid === "0.00" ? "UNPAID" : "PARTIAL",
        is_overdue: false, amount_paid: paid, balance_due: due, item_count: 1, notes: null, cancel_reason: null,
        items: PREVIEW.items.map((i) => ({ ...i, id: "i1" })), payments }; // prettier-ignore
      sales.push(sale);
      return json(201, { data: sale });
    }
    const payMatch = /^\/sales\/([\w-]+)\/payments$/.exec(path);
    if (payMatch) {
      if (!state.permissions.includes("payments:create")) return error(403, "PERMISSION_DENIED", "Not allowed");
      const sale = sales.find((x) => x.id === payMatch[1]);
      if (!sale) return error(404, "NOT_FOUND", "Sale not found");
      if (Number(body.amount) > Number(sale.balance_due)) {
        return json(422, { error: { code: "VALIDATION_ERROR", message: "Some fields are invalid",
          details: [{ field: "amount", message: "That's more than the ₹254.00 still due" }] } }); // prettier-ignore
      }
      sale.payments = [...sale.payments, { id: `pay-${sale.payments.length + 1}`, sale_id: sale.id, payment_date: "2026-10-13",
        amount: body.amount, method: body.method, reference: body.reference ?? null, is_voided: false }]; // prettier-ignore
      sale.balance_due = "0.00";
      sale.amount_paid = sale.total;
      sale.payment_status = "PAID";
      return json(201, { data: sale });
    }
    // ---- M4 ----
    const reportMatch = /^\/reports\/(\w+)$/.exec(path);
    if (reportMatch) {
      return json(200, { data: {
        kind: reportMatch[1], title: reportMatch[1] === "sales" ? "Sales by day" : "Business summary",
        date_from: query.get("date_from"), date_to: query.get("date_to"), group_by: query.get("group_by"),
        columns: [{ key: "label", label: "Day", type: "text", summed: false }, { key: "amount", label: "Sales", type: "money", summed: true },
          { key: "month", label: "Month", type: "month", summed: false }],
        rows: [{ label: "Mon", amount: "125000.50", month: "2026-10-01" }], totals: { label: null, amount: "125000.50", month: null },
        notes: ["Cancelled sales are not included."] } }); // prettier-ignore
    }
    if (path === "/notifications/unread-count") return json(200, { data: { count: notifications.filter((n) => !n.is_read).length } });
    if (path === "/notifications") return page(notifications);
    if (path === "/notifications/read-all") {
      notifications.forEach((n) => (n.is_read = true));
      return json(200, { data: null });
    }
    const readMatch = /^\/notifications\/([\w-]+)\/read$/.exec(path);
    if (readMatch) {
      const n = notifications.find((x) => x.id === readMatch[1]);
      if (n) n.is_read = true;
      return json(200, { data: n });
    }
    if (path === "/assistant/status") {
      return json(200, { data: { available: state.assistant === "ok", reason: state.assistant, questions_used: 3,
        questions_limit: 200, areas: ["sales"] } }); // prettier-ignore
    }
    if (path === "/assistant/ask") {
      const proposes = /task/i.test(body.question);
      const action = proposes ? { id: "a1", kind: "CREATE_TASK" as const, summary: "Create task: Call Ravi tomorrow", status: "PROPOSED", error: null } : null;
      if (action) actions[action.id] = action;
      const conversation = { id: body.conversation_id ?? "conv1", title: "Sales this month", created_at: "2026-10-14T05:00:00Z", updated_at: "2026-10-14T05:00:00Z" };
      return json(200, { data: { conversation,
        question: { id: `q${Object.keys(actions).length}${body.question.length}`, role: "USER", content: body.question, sources: [], actions: [], created_at: "2026-10-14T05:00:00Z" },
        answer: { id: `ans${body.question.length}`, role: "ASSISTANT", content: proposes ? "I can create that task." : "You sold Rs 1,25,000.50 this month.",
          sources: [{ tool: "sales_report", label: "Sales report", period: "1–14 Oct 2026" }], actions: action ? [action] : [],
          created_at: "2026-10-14T05:00:01Z" } } }); // prettier-ignore
    }
    const actionMatch = /^\/assistant\/actions\/([\w-]+)\/(confirm|cancel)$/.exec(path);
    if (actionMatch) {
      const action = actions[actionMatch[1]];
      action.status = actionMatch[2] === "confirm" ? "CONFIRMED" : "CANCELLED";
      return json(200, { data: action });
    }
    if (path === "/assistant/conversations") {
      return json(200, { data: [{ id: "old1", title: "Dues last week", created_at: "2026-10-07T05:00:00Z", updated_at: "2026-10-07T05:00:00Z" }] });
    }
    if (path === "/assistant/conversations/old1" && call.method === "GET") {
      return json(200, { data: { id: "old1", title: "Dues last week", created_at: "2026-10-07T05:00:00Z", updated_at: "2026-10-07T05:00:00Z",
        messages: [{ id: "om1", role: "ASSISTANT", content: "Ravi Traders owes the most.", sources: [], actions: [], created_at: "2026-10-07T05:00:00Z" }] } }); // prettier-ignore
    }

    // ---- M3 ----
    if (path === "/collections/summary") {
      return json(200, { data: { customers_owing: 1, outstanding: "15000.00", overdue: "5000.00", overdue_customers: 1,
        promised_pending: "0.00", promises_due_today: 0, promises_due_today_amount: "0.00", broken_promises: 0 } }); // prettier-ignore
    }
    if (path === "/collections") {
      const rows = [{ customer_id: "c1", name: "Ravi Traders", phone: "+919876543210", outstanding: "15000.00", overdue: "5000.00",
        open_invoices: 2, days_late: 12, last_payment_date: "2026-09-30", last_followup_at: null, last_followup_kind: null,
        promise: null }]; // prettier-ignore
      return page(query.get("view") === "broken" ? [] : rows);
    }
    const collMatch = /^\/customers\/([\w-]+)\/(collections|promises|followups|reminder)$/.exec(path);
    if (collMatch) {
      const what = collMatch[2];
      if (what === "collections") {
        return json(200, { data: { customer_id: "c1", outstanding: "15000.00", overdue: "5000.00", open_invoices: 2,
          overdue_invoices: 1, days_late: 12, last_payment_date: "2026-09-30", promise: promises[0] ?? null, promises,
          followups } }); // prettier-ignore
      }
      if (!state.permissions.includes("collections:manage")) return error(403, "PERMISSION_DENIED", "Not allowed");
      if (what === "promises") {
        const promise = { id: `pr${promises.length + 1}`, amount: body.amount, made_on: "2026-10-14", promised_date: body.promised_date,
          note: body.note ?? null, outcome: "PENDING", paid_towards: "0.00" }; // prettier-ignore
        promises.unshift(promise);
        return json(201, { data: promise });
      }
      if (what === "followups") {
        const f = { id: `f${followups.length + 1}`, kind: body.kind, note: body.note ?? null, created_by_name: "Asha",
          created_at: "2026-10-14T05:00:00Z" }; // prettier-ignore
        followups.unshift(f);
        return json(201, { data: f });
      }
      const tone = query.get("tone") ?? "friendly";
      const message = tone === "firm" ? "Ravi ji, Rs 15,000.00 is overdue. Please pay today." : "Namaste Ravi ji, a gentle reminder: Rs 15,000.00 is pending.";
      return json(200, { data: { tone, message, phone: "+919876543210", whatsapp_number: "919876543210",
        outstanding: "15000.00", overdue: "5000.00" } }); // prettier-ignore
    }
    if (path === "/inventory") return page(stock.filter((x) => query.get("status") !== "out" || x.is_out_of_stock));
    const adjustMatch = /^\/inventory\/([\w-]+)\/adjust$/.exec(path);
    if (adjustMatch) {
      const item = stock.find((x) => x.id === adjustMatch[1]);
      if (!item) return error(404, "NOT_FOUND", "Product not found");
      item.stock_quantity = body.mode === "add" ? String(Number(item.stock_quantity) + Number(body.quantity)) : body.quantity;
      return json(200, { data: { product: item, transaction: { id: "m2", movement: "ADJUSTMENT", quantity: body.quantity,
        balance_after: item.stock_quantity, reason: body.reason ?? null, created_by_name: "Asha", created_at: "2026-10-14T05:00:00Z" } } }); // prettier-ignore
    }
    if (/^\/inventory\/[\w-]+\/transactions$/.test(path)) {
      return page([{ id: "m1", movement: "OPENING", quantity: "40", balance_after: "40", reason: null, created_by_name: "Asha",
        created_at: "2026-10-01T05:00:00Z" }]); // prettier-ignore
    }
    const productMatch = /^\/products\/([\w-]+)$/.exec(path);
    if (productMatch) {
      const item = stock.find((x) => x.id === productMatch[1]);
      return item ? json(200, { data: item }) : error(404, "NOT_FOUND", "Product not found");
    }
    if (path === "/expense-categories") {
      return json(200, { data: [{ id: "cat1", name: "Rent", is_archived: false }, { id: "cat2", name: "Electricity", is_archived: false }] });
    }
    if (path === "/expenses/summary") {
      return json(200, { data: { count: expenses.length, total: expenses.length ? "1180.00" : "0.00", gst_total: "0.00" } });
    }
    if (path === "/expenses" && call.method === "GET") return page(expenses);
    if (path === "/expenses" && call.method === "POST") {
      const e = { id: `e${expenses.length + 1}`, expense_date: "2026-10-14", category: { id: body.category_id, name: "Electricity",
        is_archived: false }, amount: body.amount, gst_amount: body.gst_amount, payee: body.payee ?? null,
        payment_method: body.payment_method, reference: null, notes: null }; // prettier-ignore
      expenses.unshift(e);
      return json(201, { data: e });
    }
    if (path === "/tasks" && call.method === "GET") {
      const done = query.get("status") === "done";
      return page(tasks.filter((x) => (x.status === "DONE") === done));
    }
    if (path === "/tasks" && call.method === "POST") {
      const task: Task = { id: `t${tasks.length + 1}`, title: body.title, description: body.description ?? null, status: "TODO",
        priority: body.priority, due_date: body.due_date ?? null, is_overdue: false, assignee: { id: "u1", full_name: "Asha" },
        customer: null, can_edit: true }; // prettier-ignore
      tasks.push(task);
      return json(201, { data: task });
    }
    const taskMatch = /^\/tasks\/([\w-]+)$/.exec(path);
    if (taskMatch && call.method === "PATCH") {
      const task = tasks.find((x) => x.id === taskMatch[1]);
      if (!task) return error(404, "NOT_FOUND", "Task not found");
      task.status = body.status;
      return json(200, { data: task });
    }
    if (path === "/suppliers") {
      return page([{ id: "sup1", name: "Gupta Wholesale", phone: null, gstin: "27AAPFU0939F1ZV", city: "Pune", balance_due: "0.00" }]);
    }
    if (path === "/purchases/preview") {
      if (state.planBlocksPurchases) {
        return error(403, "FEATURE_NOT_IN_PLAN", "Suppliers & purchases isn't included in the Starter plan.");
      }
      return json(200, { data: { supply_type: "INTRA", subtotal: "600.00", discount_total: "0.00", tax_total: "108.00",
        cgst_total: "54.00", sgst_total: "54.00", igst_total: "0.00", total: "708.00",
        items: [{ description: "LED Bulb 9W", quantity: "10", unit_cost: "60.00", tax_rate: "18.00", total: "708.00" }] } }); // prettier-ignore
    }
    if (path === "/purchases" && call.method === "GET") return page(purchases);
    if (path === "/purchases" && call.method === "POST") {
      const bill: Purchase = { id: `pu${purchases.length + 1}`, display_number: `P-${purchases.length + 1}`, bill_number: body.bill_number ?? null,
        supplier: { id: "sup1", name: "Gupta Wholesale", gstin: null }, bill_date: "2026-10-14", due_date: null, status: "COMPLETED",
        payment_status: "UNPAID", is_overdue: false, total: "708.00", amount_paid: "0.00", balance_due: "708.00", supply_type: "INTRA",
        subtotal: "600.00", discount_total: "0.00", tax_total: "108.00", cgst_total: "54.00", sgst_total: "54.00", igst_total: "0.00",
        notes: null, cancel_reason: null, items: [{ id: "pi1", description: "LED Bulb 9W", quantity: "10", unit_cost: "60.00",
        tax_rate: "18.00", total: "708.00" }], payments: [] }; // prettier-ignore
      purchases.push(bill);
      return json(201, { data: bill });
    }
    const purPay = /^\/purchases\/([\w-]+)\/payments$/.exec(path);
    if (purPay) {
      const bill = purchases.find((x) => x.id === purPay[1]);
      if (!bill) return error(404, "NOT_FOUND", "Purchase not found");
      bill.payments = [{ id: "sp1", payment_date: "2026-10-14", amount: body.amount, method: body.method, reference: body.reference ?? null, voided_at: null }];
      bill.amount_paid = body.amount;
      bill.balance_due = "0.00";
      bill.payment_status = "PAID";
      return json(201, { data: bill });
    }
    const purMatch = /^\/purchases\/([\w-]+)$/.exec(path);
    if (purMatch) {
      const bill = purchases.find((x) => x.id === purMatch[1]);
      return bill ? json(200, { data: bill }) : error(404, "NOT_FOUND", "Purchase not found");
    }

    const saleMatch = /^\/sales\/([\w-]+)$/.exec(path);
    if (saleMatch) {
      const sale = sales.find((x) => x.id === saleMatch[1]);
      return sale ? json(200, { data: sale }) : error(404, "NOT_FOUND", "Sale not found");
    }
    if (path === "/auth/switch-organization") {
      const m = SESSION.memberships.find((x) => x.organization_id === body.organization_id);
      if (!m) return error(404, "ORGANIZATION_NOT_FOUND", "Business not found");
      organization = { ...SESSION.organization!, ...organization, id: m.organization_id, name: m.organization_name, role: m.role };
      return json(200, { data: { ...SESSION, organization } });
    }
    return error(404, "NOT_FOUND", "Resource not found");
  });

  return {
    fetch: fetchImpl,
    calls,
    state,
    /** Makes the current access token stale, as if it had expired. */
    expireAccess: () => {
      access = `expired-${counter}`;
    },
  };
}
