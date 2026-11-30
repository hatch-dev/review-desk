import { test, expect, ACCOUNTS, expectCleanBrowser } from "./fixtures.mjs";

test.describe("Authentication", () => {
  test("unauthenticated visitors are redirected to the login page", async ({ page, monitor }) => {
    await page.goto("projects");
    await expect(page).toHaveURL(/\/review-desk\/login$/);
    await expect(page.getByText("Login to your account")).toBeVisible();
    expectCleanBrowser(monitor);
  });

  test("REGRESSION: a wrong password shows an error message", async ({ page, monitor }) => {
    await page.goto("login");
    await page.getByPlaceholder("Email address").fill(ACCOUNTS.admin.email);
    await page.getByPlaceholder("Password").fill("definitely-wrong");
    await page.getByRole("button", { name: "Login" }).click();
    await expect(page.getByRole("alert")).toHaveText("Invalid email or password");
    await expect(page).toHaveURL(/\/login$/);
    expectCleanBrowser(monitor, { allowHttp: [401] });
  });

  test("super admin can log in through the form and log out", async ({ page, monitor }) => {
    await page.goto("login");
    await page.getByPlaceholder("Email address").fill(ACCOUNTS.superAdmin.email);
    await page.getByPlaceholder("Password").fill(ACCOUNTS.superAdmin.password);
    await page.getByRole("button", { name: "Login" }).click();
    await expect(page.getByRole("heading", { name: /Welcome back/ })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("pd_token"))).toBeTruthy();

    await page.locator(".p-avatar").click();
    await page.getByRole("button", { name: "Logout" }).click();
    await expect(page).toHaveURL(/\/login$/);
    expect(await page.evaluate(() => localStorage.getItem("pd_token"))).toBeNull();
    expectCleanBrowser(monitor);
  });
});

test.describe("Permissions in the UI", () => {
  test("a client does not get admin navigation and is bounced from admin pages", async ({ page, loginAs, monitor }) => {
    await loginAs("client");
    await page.goto("");
    await expect(page.getByRole("heading", { name: /Welcome back/ })).toBeVisible();
    const nav = page.locator(".sidebar-nav");
    await expect(nav.getByRole("button", { name: "Admins" })).toHaveCount(0);
    await expect(nav.getByRole("button", { name: "Clients" })).toHaveCount(0);
    await page.goto("admins");
    await expect(page).toHaveURL(/\/review-desk\/?$/);
    expectCleanBrowser(monitor);
  });

  test("a client cannot open another client's promotion", async ({ page, loginAs }) => {
    await loginAs("otherClient");
    await page.goto("promotions/1-ai-workflow-launch");
    await expect(page.getByRole("heading", { name: "AI Workflow Launch" })).toHaveCount(0);
  });
});
