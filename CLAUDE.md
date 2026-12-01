# Review Desk

Promotion review/approval platform. Live: https://cloud.hatch2web.com/review-desk

- `frontend/` — React 19 + Vite 8, served under the `/review-desk/` base path (`vite.config.mjs` + `<BrowserRouter basename="/review-desk">`).
  - **Reconstructed source:** the original source was lost. The current code was rebuilt and checked against the Oct 27 live build (same routes, API calls, texts and styles). It has been the live frontend since 2026-12-01.
  - **Backup:** the Oct 27 build is kept on the server in `/root/review-desk-deploy-backups/20261201-061250Z-frontend/`.
- `backend/` — Express + Prisma (PostgreSQL) + socket.io (`/review-desk/socket.io`). API routes are mounted at `/api/...`.

## Local development

```bash
cd backend && npm run dev     # http://localhost:4001  (needs backend/.env)
cd frontend && npm run dev    # http://localhost:5173/review-desk/
```

- `frontend/.env.development` → local backend; `frontend/.env.production` → live URLs (used by `npm run build` and CI).
- DB schema changes: add a Prisma migration; apply with `npx prisma migrate deploy`. Never edit an applied migration without approval (DEF-007: two applied migrations still block fresh databases).
- `npm run db:reset` wipes and re-seeds the **local development** DB (localhost only, refuses NODE_ENV=production, asks you to type the DB name). Tests use `npm run test:db:setup` (separate `review_desk_test` DB).
- SEO Documents upload limit: 50 MB (`lib/seoDocumentFiles.js` → `DOCUMENT_MAX_MB`, matches live).
- Background token-refresh / scheduled-post jobs are commented out in `backend/server.js` for local dev — re-enable before deploying.

## Testing

See `qa/README.md`. Short version: `cd backend && npm test` (unit), `npm run test:api` (needs `npm run test:db:setup` + `npm run test:server`), `cd frontend && npm test` (Vitest), `npm run test:e2e` (Playwright, isolated stack on :4011/:5180 — never the real DB, e-mail or S3). Test cases + results: `qa/review-desk-test-cases.xlsx`.

## Git & CI/CD

- Commit directly on `main` (no feature branches / PRs). Always show the summary and get an explicit yes before `git push origin main`. CI (`.github/workflows/ci.yml`) runs unit tests, builds the frontend and validates the backend on every push.
- Deploy is manual: Actions → **Deploy (cPanel / FTP)** → choose frontend/backend, run with *dry run* first.
- Never commit: `.env` / `.envu`, DB dumps (`*.sql` except `backend/002_seed.sql` and migrations, `*.dump`, `*.zip`), `backend/uploads/` contents, `frontend/dist/`, `node_modules/`. Backups live outside the repo in `Downloads\review-desk-backups\`.

## Daily Git check-in

When asked something like "Kal humne yeh kiya tha, aaj kya isse Git par push karna hai?":

1. `git fetch`, then `git status`, `git diff --stat`, untracked files, and unpushed commits (`git log origin/main..HEAD`, plus the current branch vs its upstream).
2. Summarize what changed since the last push, grouped by frontend / backend / CI / config, using file dates to separate "yesterday" from older work.
3. Call out anything that must not be pushed, even if `.gitignore` should catch it.
4. Propose the commit(s) — branch name and message — and **ask for confirmation. Never commit or push without an explicit yes.**
