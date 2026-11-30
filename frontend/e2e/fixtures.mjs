// Shared Playwright fixtures:
//   - `monitor` (auto): records console errors, JS exceptions, failed requests
//     and HTTP >= 400 responses for every test, attaches them to the report and
//     appends them to e2e-results/browser-issues.jsonl.
//   - `loginAs(role)`: authenticates through the real API and stores the JWT
//     the same way the app does (localStorage "pd_token").
import { test as base, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

export const API = process.env.E2E_API_URL || "http://localhost:4011";

// Seeded by backend/prisma/seed.js into the TEST database only.
export const ACCOUNTS = {
  superAdmin: { email: "superadmin@rd.local", password: "superadmin123" },
  admin: { email: "admin@rd.local", password: "password" },
  client: { email: "client@cognesense.com", password: "password" },
  otherClient: { email: "marketing@northstar.example", password: "password" },
};

const ISSUE_LOG = path.join(process.cwd(), "e2e-results", "browser-issues.jsonl");
// Noise that is not an application error (navigation-cancelled requests etc.).
const IGNORED_FAILURES = [/net::ERR_ABORTED/, /\/@vite\//, /\.hot-update\./];

export const test = base.extend({
  monitor: [
    async ({ page }, use, testInfo) => {
      const issues = { consoleErrors: [], pageErrors: [], failedRequests: [], httpErrors: [] };
      page.on("console", (m) => { if (m.type() === "error") issues.consoleErrors.push(m.text().slice(0, 300)); });
      page.on("pageerror", (e) => issues.pageErrors.push(String(e.message).slice(0, 300)));
      page.on("requestfailed", (r) => {
        const line = `${r.method()} ${r.url()} — ${r.failure()?.errorText}`;
        if (!IGNORED_FAILURES.some((re) => re.test(line))) issues.failedRequests.push(line);
      });
      page.on("response", (r) => {
        if (r.status() >= 400) issues.httpErrors.push(`${r.status()} ${r.request().method()} ${r.url()}`);
      });
      await use(issues);
      await testInfo.attach("browser-issues.json", { body: JSON.stringify(issues, null, 2), contentType: "application/json" });
      fs.mkdirSync(path.dirname(ISSUE_LOG), { recursive: true });
      fs.appendFileSync(ISSUE_LOG, JSON.stringify({ test: testInfo.titlePath.join(" › "), project: testInfo.project.name, status: testInfo.status, ...issues }) + "\n");
    },
    { auto: true },
  ],

  loginAs: async ({ page, request }, use) => {
    await use(async (who) => {
      const res = await request.post(`${API}/api/auth/login`, { data: ACCOUNTS[who] });
      expect(res.ok(), `API login for ${who}`).toBeTruthy();
      const { token } = await res.json();
      await page.addInitScript((t) => window.localStorage.setItem("pd_token", t), token);
      return token;
    });
  },
});

// Fails the test if the browser reported anything unexpected.
// `allowHttp` lists status codes a test deliberately triggers (e.g. 401 on a bad login).
export function expectCleanBrowser(issues, { allowHttp = [] } = {}) {
  // Known transport noise: when a test reloads/navigates, socket.io's last
  // long-poll request can hit the server with an already-closed session id and
  // get "400 Session ID unknown". It is not an application error.
  const isStaleSocketPoll = (l) => /^400 GET .*\/socket\.io\/\?EIO=4&transport=polling.*&sid=/.test(l);
  let socketNoise = issues.httpErrors.filter(isStaleSocketPoll).length;
  const http = issues.httpErrors.filter((l) => !isStaleSocketPoll(l) && !allowHttp.some((code) => l.startsWith(`${code} `)));
  const consoleErrors = issues.consoleErrors.filter((l) => {
    if (socketNoise > 0 && l.includes("status of 400")) { socketNoise--; return false; }
    return !allowHttp.some((code) => l.includes(`status of ${code}`));
  });
  expect.soft(issues.pageErrors, "uncaught JS exceptions").toEqual([]);
  expect.soft(http, "unexpected HTTP >= 400 responses").toEqual([]);
  expect.soft(issues.failedRequests, "failed network requests").toEqual([]);
  expect.soft(consoleErrors, "console errors").toEqual([]);
}

// Horizontal-overflow probe used by the responsive suite. Content inside an
// intentional horizontal scroller (tables) is excluded.
export async function findOverflow(page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const main = document.querySelector(".main");
    const scrollers = (el) => el.closest(".data-table-scroll, .table-wrapper .data-table-scroll, .gsc-table-wrap, .tech-audit-table-wrap");
    const offenders = [];
    for (const el of document.querySelectorAll("body *")) {
      if (el.closest(".p-sidebar:not(.open)") || scrollers(el)) continue;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || cs.position === "fixed") continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (r.right > vw + 1 || r.left < -1) {
        if (offenders.some((o) => o.el.contains(el))) continue;
        offenders.push({ el, d: `${el.tagName.toLowerCase()}.${String(el.className || "").split(" ").slice(0, 2).join(".")} [${Math.round(r.left)}→${Math.round(r.right)}]` });
      }
    }
    return {
      docOverflow: document.documentElement.scrollWidth - vw,
      mainOverflow: main ? main.scrollWidth - main.clientWidth : 0,
      offenders: offenders.map((o) => o.d).slice(0, 8),
    };
  });
}

export { expect };
