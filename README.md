# review-desk

Promotion Approval for a specific client — live at https://cloud.hatch2web.com/review-desk

| Folder | Stack |
|---|---|
| `frontend/` | React + Vite, served under `/review-desk/` |
| `backend/` | Express + Prisma (PostgreSQL) + socket.io |

## Run locally

```bash
# backend (copy .env.example to .env and fill it in first)
cd backend && npm install && npx prisma migrate deploy && npm run dev   # http://localhost:4001

# frontend
cd frontend && npm install && npm run dev                               # http://localhost:5173/review-desk/
```

## Build & deploy

- `cd frontend && npm run build` → `frontend/dist/` (build output, not committed).
- **CI** (`.github/workflows/ci.yml`) builds the frontend and checks the backend on every push and pull request.
- **Deploy** (`.github/workflows/deploy-cpanel.yml`) is started manually from the Actions tab and uploads to cPanel over FTP. Setup steps are in the comments at the top of that file.
