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
npm run test:db:setup        # create/reset review_desk_test + seed demo accounts
npm run test:server          # leave running in another terminal
npm run test:api

# Frontend — unit/component tests (Vitest + jsdom)
cd frontend
npm test

# Frontend — Playwright E2E + responsive (installed Chrome; starts the test API + frontend if needed)
npm run test:e2e             # projects: desktop 1280×800, tablet 768×1024, mobile 375×812
npm run test:e2e:report      # open the HTML report (traces + screenshots on failure)
```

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

Tests marked `REGRESSION` lock in bugs fixed during this QA cycle. The security regression tests were confirmed to **fail on the original code**.

## Known issues (open, see the Defect Log)

- **Migrations can't build a fresh database.** `20260720120000_add_campaign_share_fields` and `20260723050034_fix_user_notifications_followup` re-add columns and enum values that earlier migrations already created. This is why `setupTestDb.js` builds the test DB from `schema.prisma` with `prisma db push`. The recommended fix (idempotent SQL) needs approval, because these migrations are already applied in production.
- **Backend `npm audit`:** 12 vulnerable dependencies. 9 are fixable with `npm audit fix`; `xlsx` has no fix.
- **Admin write scope on versions:** admin version upload, edit and delete routes aren't limited to the admin's own clients.
- **Rich comments in e-mails:** they show as literal HTML tags in notification e-mails.
- **Not automated:** S3 uploads, e-mail delivery, social publishing, live SEO APIs and real iOS devices (all external dependencies). These are listed as **Blocked** in the workbook.
- **No linter or type checker** is configured in the repository.
