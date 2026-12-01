# Review Desk — QA & Testing

Test documentation and how to run every test suite.

- **Workbook:** [`review-desk-test-cases.xlsx`](review-desk-test-cases.xlsx). It has three sheets: Test Cases, Execution Summary and Defect Log.
- **Regenerate it from a fresh run:** `python qa/scripts/build_test_workbook.py <results_dir>` (needs `openpyxl`). The automated statuses come only from the run's output files, so nothing is typed in by hand.

## Safety first: tests never touch real data

Tests that change data (API and E2E) run against an **isolated stack**:

| Piece | Where | Notes |
|---|---|---|
| Database | `review_desk_test` on your local Postgres | Created by `npm run test:db:setup`. Refuses to use any DB whose name doesn't contain `test`. |
| API | `http://localhost:4011` | Started by `npm run test:server`. E-mail, S3, LinkedIn/Meta/X, Google and paid SEO APIs are all disabled. |
| Frontend | `http://localhost:5180/review-desk/` | Started automatically by Playwright, pointed at the test API. |

Your normal dev servers (`:4001` / `:5173` / `:5174`) and their data are untouched.

## Commands

```bash
# Backend — unit (no DB) and the pre-existing offline SEO suites
cd backend
npm test
npm run test:seo

# Backend — API tests (isolated server)
npm run test:db:setup        # create/reset the TEST database review_desk_test + seed demo accounts
npm run test:server          # leave running in another terminal
npm run test:api

# Frontend — unit/component tests (Vitest + jsdom)
cd frontend
npm test

# Frontend — Playwright E2E + responsive (installed Chrome; starts the test API + frontend if needed)
npm run test:e2e             # projects: desktop 1280×800, tablet 768×1024, mobile 375×812
npm run test:e2e:report      # open the HTML report (traces + screenshots on failure)
```

Two setup gotchas on Windows:
- **Drive letter:** run the frontend tests from an **uppercase** `C:\…` path. With a lowercase `c:\` working directory, every Vitest file fails with "failed to find the current suite".
- **Test API:** start `npm run test:server` from `backend/`. It reads `backend/.env` from the folder it starts in, so the copy Playwright launches from `frontend/` can't find the database setting.

Playwright output goes to `frontend/e2e-results/`, which is git-ignored:
- HTML report, JSON results and per-test traces on failure;
- full-page screenshots of every major screen at all three viewports (`screenshots/`);
- `browser-issues.jsonl`, the console errors, JS exceptions, failed requests and HTTP ≥ 400 responses captured during every test.

CI (`.github/workflows/ci.yml`) runs the backend unit and SEO suites, the frontend unit tests and the production build on every push. The API and E2E suites need Postgres, so they run locally for now.

## What is covered

| Layer | Suite | Highlights |
|---|---|---|
| Backend unit | `backend/tests/unit` | Auth middleware and role guards, data-isolation scope rules, OAuth token encryption, e-mail HTML escaping, SEO document validation |
| Backend API | `backend/tests/api` | Login/session/forged tokens, role guards, **cross-client isolation**, project → campaign CRUD, comment permissions, public share links |
| SEO (pre-existing) | `backend/scripts/testSeo*.js` | 180 offline cases across 6 suites |
| Frontend unit | `frontend/tests/unit` | Rich-comment sanitizer (XSS), helpers, API-client errors, DataTable (grid/list, ⋮ menu), ClampedText, RichCommentEditor |
| E2E | `frontend/e2e` | Login/logout, UI permissions, every sidebar module, project create/delete, rich comments, share link lifecycle, browser monitoring |
| Responsive | `frontend/e2e/responsive.spec.mjs` | 11 screens + navigation drawer + modals + grid ⋮ placement at 375 / 768 / 1280 |
| Restored live features | `frontend/e2e/restored-features.spec.mjs`, `email-promotion-display.spec.mjs` | The SEO pages restored from the live build (Analytics, Search Console, Website Authority, Documents, Reports, Technical SEO) at 375 / 768 / 1280, the 12-tab SEO menu, and the e-mail promotion form and display. The display spec runs with tracing off, because the trace recorder can't inject into the sandboxed e-mail frame. |

Tests marked `REGRESSION` lock in bugs fixed during this QA cycle. The security regression tests were confirmed to **fail on the original code**.

## Known issues (open, see the Defect Log)

- **Fresh database from migrations (DEF-007, pending approval):**
  - **Still failing:** `20260720120000_add_campaign_share_fields` and `20260723050034_fix_user_notifications_followup` repeat changes an earlier migration already made, so `prisma migrate deploy` fails on an empty database.
  - **Proposed fix, verified on throwaway copies but not applied:** `IF NOT EXISTS` on those statements. All 80 migrations then apply and match `schema.prisma`, and existing databases see no change. These migrations are already applied in shared environments, so this needs approval.
  - **Already added:** forward migration `20261130000000_add_prototype_share_columns`, for prototype columns no migration created.
  - **Workaround:** this is why `setupTestDb.js` and `db:reset` build from `schema.prisma`.
- **Backend `npm audit` (DEF-016):** 12 → 4 (critical 0, high 1, moderate 3). This came from non-breaking patch updates plus removing the unused `xlsx` package, which a whole-project search showed was never loaded. What remains needs a major upgrade or approval:
  - `nodemailer` 10: deliberately **not** upgraded; the project stays on 9.1.1. Compatibility, exposure and the upgrade plan are in [`assessments/nodemailer-v10.md`](assessments/nodemailer-v10.md). pm2 runs the live backend on Node 25.9.0 (checked 2026-11-30), which meets v10's Node 20+ requirement;
  - `uuid` 14 (the app uses only `v4()`, which isn't affected);
  - `nodemon` and `minimatch` (development only).
- **Admin write scope on versions (DEF-014):** pending until the client confirms the requirements. Deliberately not changed.
- **Not automated:** S3 uploads, e-mail delivery, social publishing, live SEO APIs and real iOS devices (all external dependencies). These are listed as **Blocked** in the workbook.
- **No linter or type checker** is configured in the repository.
