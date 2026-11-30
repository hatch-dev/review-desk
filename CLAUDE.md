# Review Desk

Promotion review/approval platform. Live: https://cloud.hatch2web.com/review-desk

- `frontend/` — React 19 + Vite 8, served under the `/review-desk/` base path (`vite.config.mjs` + `<BrowserRouter basename="/review-desk">`).
- `backend/` — Express + Prisma (PostgreSQL) + socket.io (`/review-desk/socket.io`). API routes are mounted at `/api/...`.

## Local development

```bash
cd backend && npm run dev     # http://localhost:4001  (needs backend/.env)
cd frontend && npm run dev    # http://localhost:5173/review-desk/
```

- `frontend/.env.development` → local backend; `frontend/.env.production` → live URLs (used by `npm run build` and CI).
- DB schema changes: add a Prisma migration; apply with `npx prisma migrate deploy`. Never edit an applied migration (checksum).
- Background token-refresh / scheduled-post jobs are commented out in `backend/server.js` for local dev — re-enable before deploying.

## Git & CI/CD

- Work on a feature branch, open a PR into `main`. CI (`.github/workflows/ci.yml`) builds the frontend and validates the backend on every push/PR.
- Deploy is manual: Actions → **Deploy (cPanel / FTP)** → choose frontend/backend, run with *dry run* first.
- Never commit: `.env` / `.envu`, DB dumps (`*.sql` except `backend/002_seed.sql` and migrations, `*.dump`, `*.zip`), `backend/uploads/` contents, `frontend/dist/`, `node_modules/`. Backups live outside the repo in `Downloads\review-desk-backups\`.

## Daily Git check-in

When asked something like "Kal humne yeh kiya tha, aaj kya isse Git par push karna hai?":

1. `git fetch`, then `git status`, `git diff --stat`, untracked files, and unpushed commits (`git log origin/main..HEAD`, plus the current branch vs its upstream).
2. Summarize what changed since the last push, grouped by frontend / backend / CI / config, using file dates to separate "yesterday" from older work.
3. Call out anything that must not be pushed, even if `.gitignore` should catch it.
4. Propose the commit(s) — branch name and message — and **ask for confirmation. Never commit or push without an explicit yes.**
