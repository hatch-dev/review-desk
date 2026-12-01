// E-mail promotion display restored from the live build (sender, preview text,
// send time, HTML body). Runs against the ISOLATED test stack only.
//
// Tracing is off for this file: Playwright's trace recorder injects a snapshot
// script into every frame, and the e-mail body frame is sandboxed without
// scripts (same as live), so Chrome blocks it and logs a console error that is
// not an application error. Verified: 0 console errors with tracing off and in
// a plain browser.
import { test, expect, expectCleanBrowser, API, ACCOUNTS } from "./fixtures.mjs";

test.use({ trace: "off" });

async function apiAs(request, who) {
  const res = await request.post(`${API}/api/auth/login`, { data: ACCOUNTS[who] });
  expect(res.ok(), "login").toBeTruthy();
  const { token } = await res.json();
  return { Authorization: `Bearer ${token}` };
}

test("restored: saved e-mail promotion shows sender, preview text and e-mail body (as on live)", async ({ page, request, loginAs, monitor }) => {
  const headers = await apiAs(request, "superAdmin");
  const types = await (await request.get(`${API}/api/types`, { headers })).json();
  const emailType = (Array.isArray(types) ? types : types.types || []).find((t) => /email/i.test(t.name));
  const res = await request.post(`${API}/api/promotions`, {
    headers,
    data: {
      campaignId: 1, title: "E2E E-mail Promo", type: String(emailType.id), scheduledDate: "2026-12-15",
      subjectLine: "Big December Sale", previewText: "Up to 40% off this week only",
      senderName: "Hatch2Web Team", senderEmail: "news@example.com", scheduledTime: "09:30",
      mainContent: "<p>Hello <strong>friends</strong>, our sale starts now.</p>",
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  const promo = await res.json();

  await loginAs("superAdmin");
  await page.goto(`promotions/${promo.id}`);
  const header = page.locator(".mail-header");
  await expect(header.locator(".mail-subject")).toContainText("Big December Sale");
  await expect(header.locator(".mail-from-line")).toContainText("Hatch2Web Team");
  await expect(header.locator(".mail-from-line")).toContainText("<news@example.com>");
  await expect(header.locator(".mail-date")).toContainText("09:30");
  await expect(header.locator(".mail-preview-text")).toHaveText("Up to 40% off this week only");
  // HTML body renders inside the sandboxed frame — formatted, not as raw tags.
  // Read from the parent page (allowed by allow-same-origin) so nothing runs
  // inside the script-less frame.
  await expect(page.locator("iframe.mail-body-html")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.querySelector("iframe.mail-body-html")?.contentDocument?.querySelector("strong")?.textContent))
    .toBe("friends");
  await expect(page.locator(".preview-caption")).toHaveCount(0); // no social caption box on e-mails
  expectCleanBrowser(monitor);
});
