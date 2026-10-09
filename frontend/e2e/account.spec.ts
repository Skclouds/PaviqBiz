import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

/**
 * Account emails, end to end: the stack really sends them over SMTP to Mailpit (docker compose),
 * and these tests read them back through Mailpit's API and open the real links.
 */
const MAILPIT = process.env.MAILPIT_URL ?? "http://localhost:8025";

interface MailpitSummary {
  ID: string;
  Subject: string;
}

/** The link from the newest email to `to` whose subject contains `subject`. */
async function emailLink(request: APIRequestContext, to: string, subject: string): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const search = await request.get(`${MAILPIT}/api/v1/search`, {
      params: { query: `to:"${to}"` },
    });
    const { messages } = (await search.json()) as { messages: MailpitSummary[] };
    const found = messages.find((m) => m.Subject.includes(subject));
    if (found) {
      const message = (await (
        await request.get(`${MAILPIT}/api/v1/message/${found.ID}`)
      ).json()) as {
        Text: string;
      };
      const link = /(https?:\/\/\S+#token=[\w-]+)/.exec(message.Text)?.[1];
      if (!link) throw new Error(`No link in "${found.Subject}"`);
      return link;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`No email to ${to} with subject containing "${subject}"`);
}

function person(label: string) {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  return {
    email: `e2e-${label}-${id}@example.com`,
    password: `E2e-${Math.random().toString(36).slice(2)}-Pw9`,
  };
}

async function signUp(page: Page, name: string, email: string, password: string) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
}

test.describe("account emails", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "desktop is enough");
  });

  test("an owner confirms their email and invites a teammate, who joins", async ({
    page,
    browser,
    request,
  }) => {
    const owner = person("owner");
    const teammate = person("staff");
    const business = `E2E Invite ${Date.now() % 100000}`;

    await signUp(page, "Meera Owner", owner.email, owner.password);
    await page.getByLabel("Business name").fill(business);
    await page.getByRole("button", { name: "Create business" }).click();
    await expect(page.getByText("Please confirm your email.")).toBeVisible();

    await page.goto(await emailLink(request, owner.email, "Confirm your email"));
    await expect(page.getByText("Email confirmed")).toBeVisible();
    await page.getByRole("link", { name: "Continue to PaviqBiz" }).click();
    await expect(page.getByRole("heading", { name: "Namaste, Meera" })).toBeVisible();
    await expect(page.getByText("Please confirm your email.")).toBeHidden();

    await page.goto("/settings");
    await page.getByRole("tab", { name: "Team" }).click();
    await page.getByRole("button", { name: "Invite member" }).click();
    await page.getByRole("dialog").getByLabel("Email").fill(teammate.email);
    await page.getByRole("button", { name: "Send invitation" }).click();
    await expect(page.getByText(`Invitation sent to ${teammate.email}.`)).toBeVisible();
    await expect(page.getByText("Invitations not yet accepted")).toBeVisible();

    const invite = await emailLink(request, teammate.email, `invited you to ${business}`);
    const teammateContext = await browser.newContext();
    const teammatePage = await teammateContext.newPage();
    await teammatePage.goto(invite);
    await expect(teammatePage.getByText(`Join ${business}`)).toBeVisible();
    await teammatePage.getByLabel("Your name").fill("Ravi Staff");
    await teammatePage.getByLabel("Choose a password").fill(teammate.password);
    await teammatePage.getByRole("button", { name: "Create account and join" }).click();
    await expect(teammatePage).toHaveURL(/\/dashboard$/);
    await expect(teammatePage.getByRole("heading", { name: "Namaste, Ravi" })).toBeVisible();
    // Joining by the emailed link confirmed their address: no banner for them.
    await expect(teammatePage.getByText("Please confirm your email.")).toBeHidden();
    await teammateContext.close();

    await page.reload();
    await page.getByRole("tab", { name: "Team" }).click();
    await expect(page.getByText(teammate.email)).toBeVisible();
    await expect(page.getByText("Invitations not yet accepted")).toBeHidden();
  });

  test("someone who forgot their password resets it", async ({ page, request }) => {
    const user = person("reset");
    await signUp(page, "Kiran Reset", user.email, user.password);
    await page.context().clearCookies();

    await page.goto("/login");
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await expect(page).toHaveURL(/\/forgot-password$/);
    await page.getByLabel("Email").fill(user.email);
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByText("Check your email")).toBeVisible();

    const newPassword = `${user.password}-new`;
    await page.goto(await emailLink(request, user.email, "Reset your PaviqBiz password"));
    await expect(page).not.toHaveURL(/#token=/); // the token leaves the address bar
    await page.getByLabel("New password").fill(newPassword);
    await page.getByLabel("Type it again").fill(newPassword);
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByText("Password changed")).toBeVisible();

    await page.getByRole("link", { name: "Log in" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.getByLabel("Email").fill(user.email);
    await page.getByLabel("Password", { exact: true }).fill(newPassword);
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page).toHaveURL(/\/onboarding$/); // signed in (no business yet)
  });
});
