import { expect, test } from "@playwright/test";

/**
 * The core journey of a new shop owner, through the real UI and API:
 * sign up → create a business → add a customer → bill a sale paid in cash →
 * see it on the dashboard and in reports → log out.
 */

// A throwaway account per run (and per device project), so runs never collide.
function newOwner(project: string) {
  const id = `${Date.now()}-${project}-${Math.random().toString(36).slice(2, 8)}`;
  return {
    name: "E2E Owner",
    email: `e2e-${id}@example.com`,
    // Generated per run; the account is disposable test data on the target environment.
    password: `E2e-${Math.random().toString(36).slice(2)}-Pw9`,
    business: `E2E Traders ${id.slice(-6)}`,
  };
}

test("a new owner can sign up, bill a sale and see it everywhere", async ({ page }, info) => {
  const owner = newOwner(info.project.name);

  await test.step("sign up and create the business", async () => {
    await page.goto("/signup");
    await page.getByLabel("Your name").fill(owner.name);
    await page.getByLabel("Email").fill(owner.email);
    await page.getByLabel("Password", { exact: true }).fill(owner.password);
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page).toHaveURL(/\/onboarding$/);
    await page.getByLabel("Business name").fill(owner.business);
    await page.getByRole("button", { name: "Create business" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { name: "Namaste, E2E" })).toBeVisible();
  });

  await test.step("add a customer", async () => {
    await page.goto("/customers");
    await page.getByRole("button", { name: "Add customer" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name").fill("Ravi Kumar");
    await dialog.getByLabel("Phone").fill("9876543210");
    await dialog.getByRole("button", { name: "Add customer" }).click();
    // The list renders a desktop table and phone cards; check the one on screen.
    await expect(page.getByText("Ravi Kumar").filter({ visible: true }).first()).toBeVisible();
  });

  await test.step("bill a sale paid in cash", async () => {
    await page.goto("/sales/new");
    await page.getByRole("combobox", { name: "Item 1" }).click();
    await page.keyboard.type("Wiring work");
    await page.getByRole("option", { name: /Use “Wiring work” as a custom item/ }).click();
    await page.getByLabel("Rate (₹)").fill("1000");
    await page.getByLabel("Payment received").click();
    await page.getByRole("option", { name: "Paid by cash" }).click();
    await page.getByRole("button", { name: "Save sale" }).click();

    await expect(page).toHaveURL(/\/sales\/[0-9a-f-]{36}$/);
    await expect(page.getByText("S-0001").first()).toBeVisible();
    await expect(page.getByText("Paid", { exact: true }).first()).toBeVisible();
  });

  await test.step("download the invoice PDF", async () => {
    const downloading = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download PDF" }).click();
    const file = await downloading;
    expect(file.suggestedFilename()).toBe("Invoice-S-0001.pdf");
    const path = await file.path();
    const { readFile } = await import("node:fs/promises");
    expect((await readFile(path)).subarray(0, 5).toString()).toBe("%PDF-");
  });

  await test.step("the dashboard and reports include it", async () => {
    await page.goto("/dashboard");
    await expect(page.getByText("₹1,000").first()).toBeVisible();

    await page.goto("/reports?report=summary");
    const billed = page.getByRole("row", { name: /Total billed \(incl\. GST\)/ });
    await expect(billed).toContainText("₹1,000.00");
    // Wide tables scroll inside their card; the page itself never scrolls sideways (phones).
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  await test.step("log out, and protected pages need a login again", async () => {
    // The account menu sits in the header on every screen size.
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Log out" }).click();
    await expect(page).toHaveURL(/\/login/);

    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);
  });
});

test("security headers are served", async ({ request }) => {
  const response = await request.get("/login");
  expect(response.headers()["x-frame-options"]).toBe("DENY");
  expect(response.headers()["x-content-type-options"]).toBe("nosniff");
});
