// Features restored from the live build (Oct 27) after the local source was
// rebuilt: the 12-tab SEO project nav, the five SEO pages (Analytics, Search
// Console, Website Authority, Documents, Reports), the Technical SEO extras and
// the e-mail promotion fields. Runs against the ISOLATED test stack only.
import { test, expect, findOverflow, expectCleanBrowser, API, ACCOUNTS } from "./fixtures.mjs";

const SECTIONS = [
  { section: "", heading: null },
  { section: "technical", heading: "Technical SEO" },
  { section: "analytics", heading: "Analytics" },
  { section: "search-console", heading: "Search Console" },
  { section: "website-authority", heading: "Website Authority" },
  { section: "documents", heading: "Documents" },
  { section: "reports", heading: "Reports" },
];

let seo; // { clientId, projectId } created once in the test DB

async function apiAs(request, who) {
  const res = await request.post(`${API}/api/auth/login`, { data: ACCOUNTS[who] });
  expect(res.ok(), "login").toBeTruthy();
  const { token } = await res.json();
  return { Authorization: `Bearer ${token}` };
}

test.beforeAll(async ({ request }) => {
  const headers = await apiAs(request, "superAdmin");
  const clients = await (await request.get(`${API}/api/clients`, { headers })).json();
  const clientId = (Array.isArray(clients) ? clients : clients.clients || [])[0].id;
  await request.post(`${API}/api/seo/clients`, { headers, data: { clientIds: [clientId] } });
  const res = await request.post(`${API}/api/seo/projects`, {
    headers,
    data: { clientId, name: "E2E SEO Project", websiteUrl: "https://example.com", location: "India" },
  });
  expect(res.status(), await res.text()).toBe(201);
  seo = { clientId, projectId: (await res.json()).id };
});

async function screenshot(page, testInfo, name) {
  await page.addStyleTag({ content: ".shell{height:auto!important;overflow:visible!important}.workspace,.main{overflow:visible!important}" });
  await page.screenshot({ path: `e2e-results/screenshots/${testInfo.project.name}-${name}.png`, fullPage: true });
}

for (const { section, heading } of SECTIONS) {
  const name = `seo-${section || "overview"}`;
  test(`@responsive restored ${name}: renders, no overflow, no errors`, async ({ page, loginAs, monitor }, testInfo) => {
    await loginAs("superAdmin");
    await page.goto(`seo/clients/${seo.clientId}/projects/${seo.projectId}${section ? `/${section}` : ""}`);
    if (heading) await expect(page.getByRole("heading", { name: heading, exact: false }).first()).toBeVisible();
    else await expect(page.locator(".seo-project-section-nav")).toBeVisible(); // overview: wait until loaded
    await expect(page.getByText("Project not found for this client.")).toHaveCount(0);
    await expect(page.getByText("Client not found.")).toHaveCount(0);
    await page.waitForLoadState("networkidle");
    const result = await findOverflow(page);
    expect.soft(result.docOverflow, "document is wider than the viewport").toBeLessThanOrEqual(1);
    expect.soft(result.mainOverflow, "main area scrolls horizontally").toBeLessThanOrEqual(1);
    expect.soft(result.offenders, "elements sticking out of the viewport").toEqual([]);
    await screenshot(page, testInfo, name);
    expectCleanBrowser(monitor);
  });
}

test("restored: SEO overview shows all 12 section tabs and they navigate", async ({ page, loginAs }) => {
  await loginAs("superAdmin");
  await page.goto(`seo/clients/${seo.clientId}/projects/${seo.projectId}`);
  const tabs = page.locator(".seo-project-section-nav [role=tab]");
  await expect(tabs).toHaveCount(12);
  await expect(tabs).toHaveText([
    "Overview", "Tasks", "To-Do", "Keywords", "Backlinks", "Content", "Technical SEO",
    "Analytics", "Search Console", "Website Authority", "Documents", "Reports",
  ]);
  await tabs.filter({ hasText: "Documents" }).click();
  await expect(page).toHaveURL(/\/documents$/);
  // The limit is shown in the upload dialog (50 MB, matching the backend).
  await page.getByRole("button", { name: /Upload Document/ }).first().click();
  await expect(page.getByText(/up to 50 MB/)).toBeVisible();
});

test("@responsive restored: e-mail promotion form shows the e-mail fields; social form does not", async ({ page, loginAs, monitor }, testInfo) => {
  await loginAs("superAdmin");
  await page.goto("campaigns/1-q2-product-launch");
  await page.getByRole("button", { name: /Add Promotion/ }).click();
  const dialog = page.locator(".modal, [role=dialog]").first();
  await expect(dialog).toBeVisible();
  const type = dialog.locator("select[name=type]");
  // Social type: no e-mail fields
  await type.selectOption({ label: "Social Media Campaign" });
  await expect(dialog.getByText("Email Subject")).toHaveCount(0);
  await expect(dialog.getByText("Title", { exact: true })).toBeVisible();
  // E-mail type: live's fields and labels
  await type.selectOption({ label: "Email Campaign" });
  for (const label of ["Campaign Name", "Schedule Date", "Schedule Time", "Email Subject", "Recipient / Contact List", "Sender Name", "Sender Email", "Preview Text", "Email Body"]) {
    await expect(dialog.getByText(label, { exact: true }).first(), label).toBeVisible();
  }
  const overflow = await findOverflow(page);
  expect.soft(overflow.docOverflow, "document is wider than the viewport").toBeLessThanOrEqual(1);
  await page.screenshot({ path: `e2e-results/screenshots/${testInfo.project.name}-email-promotion-form.png` });
  expectCleanBrowser(monitor);
});
