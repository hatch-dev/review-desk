// Functional coverage of every main module (desktop).
import { test, expect, expectCleanBrowser } from "./fixtures.mjs";

test.describe("Navigation", () => {
  test("every sidebar destination renders without browser errors", async ({ page, loginAs, monitor }) => {
    await loginAs("superAdmin");
    await page.goto("");
    await expect(page.getByRole("heading", { name: /Welcome back, Super Admin/ })).toBeVisible();

    const nav = page.locator(".sidebar-nav");
    const stops = [
      { button: "Marketing Projects", url: /\/projects$/, heading: "Projects" },
      { button: "Campaigns", url: /\/campaigns$/, heading: "Campaigns" },
      { button: "Calendar", url: /\/calendar$/, heading: "Promotions Calendar" },
      { button: "Promotion Types", url: /\/types$/, heading: "Promotion Types" },
      { button: "SEO Dashboard", url: /\/seo\/clients$/, heading: "SEO Dashboard" },
      { button: "Clients", url: /\/clients$/, heading: "Clients", exact: true },
      { button: "Admins", url: /\/admins$/, heading: "Admins" },
      { button: "Prototype", url: /\/prototype$/, heading: "Prototypes" },
      { button: "Dashboard", url: /\/review-desk\/?$/, heading: /Welcome back/ },
    ];
    for (const stop of stops) {
      await nav.getByRole("button", { name: stop.button, exact: true }).first().click();
      await expect(page, stop.button).toHaveURL(stop.url);
      await expect(page.locator(".main h1").first(), stop.button).toHaveText(stop.heading);
    }
    expectCleanBrowser(monitor);
  });
});

test.describe("Dashboard", () => {
  test("stats, project filter and Upcoming Promotions (list + grid at desktop)", async ({ page, loginAs, monitor }) => {
    await loginAs("superAdmin");
    await page.goto("");
    await expect(page.locator(".stat-card").first()).toBeVisible();

    // project filter dropdown
    await page.locator(".project-filter-trigger").click();
    await expect(page.locator(".project-filter-panel")).toBeVisible();
    await page.locator(".project-filter-option", { hasText: "Cognesense Projects" }).click();
    await expect(page.locator(".project-filter-label")).toHaveText("Cognesense Projects");

    // REGRESSION: List/Grid toggle is available at 1280px
    const main = page.locator(".dashboard-main");
    await expect(main.getByRole("button", { name: "List view" })).toBeVisible();
    await main.getByRole("button", { name: "Grid view" }).click();
    await expect(main.locator(".data-card").first()).toBeVisible();
    expectCleanBrowser(monitor);
  });
});

test.describe("Projects & campaigns", () => {
  test("create a project through the modal, find it, then delete it via the ⋮ menu", async ({ page, loginAs, monitor }) => {
    const name = `E2E Project ${Date.now()}`;
    await loginAs("admin");
    await page.goto("projects");
    await page.getByRole("button", { name: "New Project" }).click();

    const modal = page.locator("form.modal");
    await expect(modal.getByRole("heading", { name: "New Project" })).toBeVisible();
    // required-field validation: submitting empty keeps the modal open
    await modal.getByRole("button", { name: "Save" }).click();
    await expect(modal).toBeVisible();

    await modal.locator('input[name="name"]').fill(name);
    const clientSelect = modal.locator('select[name="clientIds"]');
    const optionValue = await clientSelect.locator("option", { hasText: "Cognesense Client" }).getAttribute("value");
    await clientSelect.selectOption(optionValue);
    await modal.locator('input[name="description"]').fill("Created by Playwright");
    await modal.getByRole("button", { name: "Save" }).click();
    await expect(page.locator(".swal2-popup")).toContainText("Project created!");
    await expect(modal).toHaveCount(0);

    await page.getByPlaceholder("Search...").fill(name);
    const row = page.locator("tr", { hasText: name });
    await expect(row).toHaveCount(1);

    await row.locator(".table-actions-trigger").click();
    await page.getByRole("menuitem", { name: /Delete/ }).click();
    await page.getByRole("button", { name: "Yes, delete it" }).click();
    await expect(page.locator("tr", { hasText: name })).toHaveCount(0);
    expectCleanBrowser(monitor);
  });

  test("campaign detail lists its promotions and links to the promotion page", async ({ page, loginAs, monitor }) => {
    await loginAs("admin");
    await page.goto("campaigns/1-q2-product-launch");
    // REGRESSION: the Upcoming tab no longer claims the campaign has no promotions
    await page.getByRole("button", { name: /^Upcoming \(\d+\)$/ }).click();
    await expect(page.getByText("No upcoming promotions — check the Today or Past tab.")).toBeVisible();
    // seeded promotions are dated April 2026 → they live under the Past tab
    await page.getByRole("button", { name: /^Past \(\d+\)$/ }).click();
    await expect(page.getByText("AI Workflow Launch").first()).toBeVisible();
    await expect(page.getByText("April Newsletter").first()).toBeVisible();
    expectCleanBrowser(monitor);
  });
});

test.describe("Clients, Admins, Types, Prototypes", () => {
  test("clients list shows seeded clients", async ({ page, loginAs, monitor }) => {
    await loginAs("superAdmin");
    await page.goto("clients");
    await expect(page.getByText("Cognesense Client").first()).toBeVisible();
    await expect(page.getByText("Northstar Marketing").first()).toBeVisible();
    expectCleanBrowser(monitor);
  });

  test("admins list + New Admin modal opens with its fields and cancels cleanly", async ({ page, loginAs, monitor }) => {
    await loginAs("superAdmin");
    await page.goto("admins");
    await expect(page.getByText("admin@rd.local").first()).toBeVisible();
    await page.getByRole("button", { name: "Create Admin" }).click();
    const modal = page.locator(".modal").last();
    await expect(modal.getByText("Assign Clients")).toBeVisible();
    await expect(modal.getByPlaceholder("Enter email address")).toBeVisible();
    await modal.getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator(".modal")).toHaveCount(0);
    expectCleanBrowser(monitor);
  });

  test("promotion types list shows seeded types", async ({ page, loginAs, monitor }) => {
    await loginAs("superAdmin");
    await page.goto("types");
    await expect(page.getByText("Social Media Campaign").first()).toBeVisible();
    await expect(page.getByText("Email Campaign").first()).toBeVisible();
    expectCleanBrowser(monitor);
  });

  test("prototypes page: empty state, Add Prototype modal opens and cancels", async ({ page, loginAs, monitor }) => {
    await loginAs("superAdmin");
    await page.goto("prototype");
    await expect(page.locator(".main h1")).toHaveText("Prototypes");
    await page.getByRole("button", { name: "Add Prototype" }).click();
    await expect(page.locator("form.modal")).toBeVisible();
    await page.locator("form.modal").getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator("form.modal")).toHaveCount(0);
    expectCleanBrowser(monitor);
  });
});
