// Responsive checks at desktop (1280×800), tablet (768×1024) and mobile
// (375×812) — every test here is tagged @responsive so it runs in all three
// Playwright projects. Full-page screenshots go to e2e-results/screenshots/.
import { test, expect, findOverflow, expectCleanBrowser } from "./fixtures.mjs";

const ROUTES = [
  { name: "dashboard", path: "", ready: ".stat-card" },
  { name: "projects", path: "projects", ready: ".main h1" },
  { name: "campaigns", path: "campaigns", ready: ".main h1" },
  { name: "campaign-detail", path: "campaigns/1-q2-product-launch", ready: ".main" },
  { name: "promotion-detail", path: "promotions/1-ai-workflow-launch", ready: ".promo-preview" },
  { name: "calendar", path: "calendar", ready: ".main h1" },
  { name: "clients", path: "clients", ready: ".main h1" },
  { name: "admins", path: "admins", ready: ".main h1" },
  { name: "types", path: "types", ready: ".main h1" },
  { name: "prototypes", path: "prototype", ready: ".main h1" },
  { name: "seo-clients", path: "seo/clients", ready: ".main h1" },
];

async function screenshot(page, testInfo, name) {
  // Let the inner scroll container expand so the capture shows the whole page.
  await page.addStyleTag({ content: ".shell{height:auto!important;overflow:visible!important}.workspace,.main{overflow:visible!important}" });
  await page.screenshot({ path: `e2e-results/screenshots/${testInfo.project.name}-${name}.png`, fullPage: true });
}

for (const route of ROUTES) {
  test(`@responsive ${route.name}: no horizontal overflow or clipped content`, async ({ page, loginAs, monitor }, testInfo) => {
    await loginAs("superAdmin");
    await page.goto(route.path);
    await expect(page.locator(route.ready).first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    const result = await findOverflow(page);
    expect.soft(result.docOverflow, "document is wider than the viewport").toBeLessThanOrEqual(1);
    expect.soft(result.mainOverflow, "main area scrolls horizontally").toBeLessThanOrEqual(1);
    expect.soft(result.offenders, "elements sticking out of the viewport").toEqual([]);
    await screenshot(page, testInfo, route.name);
    expectCleanBrowser(monitor);
  });
}

test("@responsive navigation: sidebar on desktop, drawer on tablet/mobile", async ({ page, loginAs, monitor }, testInfo) => {
  await loginAs("superAdmin");
  await page.goto("");
  const toggle = page.locator(".p-topbar-toggle");
  const sidebar = page.locator(".p-sidebar");
  if (testInfo.project.name === "desktop") {
    await expect(toggle).toBeHidden();
    await expect(sidebar.getByRole("button", { name: "Admins" })).toBeVisible();
  } else {
    await expect(toggle).toBeVisible();
    await expect(sidebar.getByRole("button", { name: "Admins" })).toBeHidden();
    await toggle.click();
    await expect(sidebar).toHaveClass(/open/);
    await sidebar.getByRole("button", { name: "Admins" }).click();
    await expect(page).toHaveURL(/\/admins$/);
    await expect(sidebar).not.toHaveClass(/open/);
  }
  expectCleanBrowser(monitor);
});

test("@responsive modals fit the viewport (New Project, Share Campaign)", async ({ page, loginAs, monitor }, testInfo) => {
  await loginAs("admin");
  const vw = page.viewportSize().width;

  await page.goto("projects");
  await page.getByRole("button", { name: "New Project" }).click();
  const projectModal = page.locator("form.modal");
  await expect(projectModal).toBeVisible();
  let box = await projectModal.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(vw + 1);
  await expect(projectModal.getByRole("button", { name: "Save" })).toBeInViewport();
  await projectModal.getByRole("button", { name: "Cancel" }).click();

  await page.goto("campaigns/1-q2-product-launch");
  await page.locator(".page-head").getByRole("button", { name: "Share" }).click();
  const share = page.locator(".modal.share-modal");
  await expect(share).toBeVisible();
  box = await share.boundingBox();
  expect(box.x + box.width).toBeLessThanOrEqual(vw + 1);
  // Login-required link: input and Copy button both fully visible and usable
  const loginRow = share.locator(".share-link-row").last();
  const input = loginRow.locator("input");
  const copy = loginRow.getByRole("button", { name: /Copy/ });
  await expect(input).toBeVisible();
  await expect(copy).toBeVisible();
  const ib = await input.boundingBox();
  const cb = await copy.boundingBox();
  expect(ib.width).toBeGreaterThan(150);
  expect(cb.x + cb.width).toBeLessThanOrEqual(box.x + box.width + 1);
  await page.screenshot({ path: `e2e-results/screenshots/${testInfo.project.name}-share-modal.png` });
  expectCleanBrowser(monitor);
});

test("@responsive calendar header buttons fit, don't overlap and are easy to tap (DEF-011)", async ({ page, loginAs }, testInfo) => {
  await loginAs("superAdmin");
  await page.goto("calendar");
  const head = page.locator(".calendar-head-btn");
  await expect(head).toBeVisible();
  const vw = page.viewportSize().width;
  const boxes = await head.locator(":scope > *").evaluateAll((els) => els.map((el) => {
    const r = el.getBoundingClientRect();
    return { tag: el.tagName.toLowerCase(), text: (el.innerText || el.value || "").trim().slice(0, 30), x: r.x, y: r.y, w: r.width, h: r.height, clipped: el.scrollWidth > el.clientWidth + 1 };
  }));
  expect(boxes.length).toBeGreaterThanOrEqual(3);
  for (const b of boxes) {
    expect.soft(b.x, `${b.text} starts on screen`).toBeGreaterThanOrEqual(0);
    expect.soft(b.x + b.w, `${b.text} ends on screen`).toBeLessThanOrEqual(vw + 1);
    expect.soft(b.h, `${b.text} is at least 36px tall`).toBeGreaterThanOrEqual(36);
    expect.soft(b.clipped, `${b.text} text not clipped`).toBe(false);
  }
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    const overlap = a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
    expect.soft(overlap, `${a.text} / ${b.text} overlap`).toBe(false);
  }
  await head.screenshot({ path: `e2e-results/screenshots/${testInfo.project.name}-calendar-header.png` });
});

test("@responsive grid cards keep the ⋮ menu in the top-right corner", async ({ page, loginAs }) => {
  await loginAs("superAdmin");
  await page.goto("admins");
  // Wait for the Admin List to render before switching views (an immediate
  // isVisible() check raced the page load and was flaky).
  const toggle = page.locator(".data-table-view-toggle").first().getByRole("button", { name: "Grid view" });
  await expect(toggle).toBeVisible();
  await toggle.click();
  const card = page.locator(".data-card").first();
  await expect(card).toBeVisible();
  const cardBox = await card.boundingBox();
  const menuBox = await card.locator(".data-card-menu .table-actions-trigger").boundingBox();
  expect(menuBox.y - cardBox.y).toBeLessThan(40);
  expect(cardBox.x + cardBox.width - (menuBox.x + menuBox.width)).toBeLessThan(40);
});

test("dashboard stat cards keep icon, label and arrow inside the card from 900px up", async ({ page, loginAs }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "resizes the viewport itself; run once");
  await loginAs("superAdmin");
  for (const width of [901, 1024, 1100, 1200, 1280, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("");
    await expect(page.locator(".dashboard-home-grid .stat-card").first()).toBeVisible();
    const sticking = await page.evaluate(() =>
      [...document.querySelectorAll(".dashboard-home-grid > .stat-card")].flatMap((card) => {
        const c = card.getBoundingClientRect();
        const cs = getComputedStyle(card);
        const right = c.right - parseFloat(cs.paddingRight) + 0.5;
        return [...card.querySelectorAll(".stat-label, .stat-arrow, .stat-sub, .stat-value")]
          .filter((el) => el.getBoundingClientRect().right > right)
          .map((el) => `${card.querySelector(".stat-label")?.textContent.trim()}: ${el.className}`);
      }));
    expect(sticking, `text sticking out of stat cards at ${width}px`).toEqual([]);
  }
});

test("@responsive dashboard 'All Projects' filter opens fully on screen and filters", async ({ page, loginAs }) => {
  await loginAs("superAdmin");
  await page.goto("");
  await page.locator(".project-filter-trigger").click();
  const panel = page.locator(".project-filter-panel");
  await expect(panel).toBeVisible();
  const box = await panel.boundingBox();
  const vw = page.viewportSize().width;
  expect(box.x, "panel starts off the left edge").toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, "panel runs off the right edge").toBeLessThanOrEqual(vw);
  const option = panel.getByText("Cognesense Projects", { exact: true });
  await expect(option).toBeVisible();
  await option.click();
  await expect(page.locator(".project-filter-label")).toHaveText("Cognesense Projects");
});

test("@responsive notification badge sits on the bell's top-right corner (client)", async ({ page, loginAs }, testInfo) => {
  for (const count of [49, 120]) {
    // Fake unread notifications in the browser only (nothing is written to the DB).
    await page.unroute(/\/api\/notifications(\?.*)?$/);
    await page.route(/\/api\/notifications(\?.*)?$/, (route) =>
      route.fulfill({
        json: Array.from({ length: count }, (_, i) => ({
          id: 900000 + i, type: "comment", title: `Test ${i}`, message: "", promotionId: null,
          projectId: null, isRead: false, createdAt: new Date().toISOString(),
        })),
      }));
    if (count === 49) await loginAs("client");
    await page.goto("");
    const badge = page.locator(".notification-tab .notif-badge");
    await expect(badge).toHaveText(count > 99 ? "99+" : String(count));
    const icon = await page.locator(".notification-tab svg").boundingBox();
    const b = await badge.boundingBox();
    const iconRight = icon.x + icon.width;
    // The badge must overlap the icon's top-right corner: straddle its right edge and its top edge.
    expect(b.x, `badge (${count}) starts right of the icon`).toBeLessThan(iconRight);
    expect(b.x + b.width, `badge (${count}) ends left of the icon's right edge`).toBeGreaterThan(iconRight);
    expect(b.y, `badge (${count}) starts below the icon's top`).toBeLessThan(icon.y);
    expect(b.y + b.height, `badge (${count}) floats above the icon`).toBeGreaterThan(icon.y);
    expect(b.x + b.width, "badge runs off the screen").toBeLessThanOrEqual(page.viewportSize().width);
    if (count === 49) await page.locator(".p-topbar").screenshot({ path: `e2e-results/screenshots/${testInfo.project.name}-notif-badge.png` });
  }
});
