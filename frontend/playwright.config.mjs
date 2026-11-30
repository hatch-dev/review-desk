import { defineConfig } from "@playwright/test";

// End-to-end tests run against an ISOLATED stack so they can create/delete
// data freely without touching real data or sending real e-mails:
//   - API:      backend/scripts/startTestServer.js → test DB, integrations off (:4011)
//   - Frontend: a dedicated Vite dev server on :5180 pointed at that API
// Both are started automatically (or reused if already running).
// Prepare the test DB once with:  cd backend && npm run test:db:setup
const API = process.env.E2E_API_URL || "http://localhost:4011";
const FRONT = process.env.E2E_BASE_URL || "http://localhost:5180/review-desk/";

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./e2e-results/artifacts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [
    ["list"],
    ["html", { outputFolder: "e2e-results/html-report", open: "never" }],
    ["json", { outputFile: "e2e-results/results.json" }],
  ],
  use: {
    baseURL: FRONT,
    channel: "chrome", // use the installed Chrome — no browser download needed
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
    // Tablet/mobile run the responsive suite (tests tagged @responsive).
    { name: "tablet", grep: /@responsive/, use: { viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: true } },
    { name: "mobile", grep: /@responsive/, use: { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } },
  ],
  webServer: [
    {
      command: "node ../backend/scripts/startTestServer.js",
      url: `${API}/health`,
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      command: "npx vite --port 5180 --strictPort",
      url: FRONT,
      reuseExistingServer: true,
      timeout: 60_000,
      env: { VITE_API_URL: API, VITE_SOCKET_URL: API, VITE_SOCKET_PATH: "/review-desk/socket.io" },
    },
  ],
});
