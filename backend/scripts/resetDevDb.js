// npm run db:reset — wipe and rebuild the LOCAL DEVELOPMENT database.
//
// DESTRUCTIVE: every table in the database named by DATABASE_URL is dropped
// and recreated, then the demo seed data is loaded. All existing data is lost.
//
// Safety guards (all must pass):
//   - refuses when NODE_ENV=production
//   - refuses unless the database host is localhost / 127.0.0.1 / ::1
//   - asks you to type the database name to confirm (or pass --yes in scripts)
//
// Steps:
//   1. prisma db push --force-reset   → schema built from prisma/schema.prisma
//   2. prisma migrate resolve --applied <each migration>
//        → migration history recorded as applied, so later `migrate deploy`
//          only runs NEW migrations
//   3. node prisma/seed.js            → demo accounts and sample data
//
// Why not `prisma migrate reset`: the migration history cannot yet build an
// empty database (DEF-007 — two applied migrations repeat earlier changes;
// fixing them needs approval). Once that is approved, this script can simply
// call `prisma migrate reset --force`.
//
// For automated tests use `npm run test:db:setup` (separate test database).
require("dotenv").config();
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const readline = require("readline");

const backend = path.join(__dirname, "..");
const prismaCli = path.join(backend, "node_modules", "prisma", "build", "index.js");
const yes = process.argv.includes("--yes");

function fail(msg) {
  console.error(`\n✗ db:reset refused: ${msg}\n`);
  process.exit(1);
}

if (!process.env.DATABASE_URL) fail("DATABASE_URL is not set.");
if (String(process.env.NODE_ENV).toLowerCase() === "production") fail("NODE_ENV is 'production'. This command is for local development only.");

let url;
try { url = new URL(process.env.DATABASE_URL); } catch { fail("DATABASE_URL is not a valid URL."); }
const host = url.hostname.replace(/^\[|\]$/g, "");
const dbName = decodeURIComponent(url.pathname.replace(/^\//, ""));
if (!["localhost", "127.0.0.1", "::1"].includes(host)) fail(`database host "${host}" is not local. Only localhost databases can be reset.`);
if (!dbName) fail("DATABASE_URL has no database name.");

function prisma(args) {
  return execFileSync(process.execPath, [prismaCli, ...args], { cwd: backend, env: process.env, stdio: "pipe", encoding: "utf8" });
}

async function confirm() {
  if (yes) return true;
  if (!process.stdin.isTTY) fail("not running in an interactive terminal — re-run with --yes if you really mean it.");
  console.log(`\n⚠  This will DELETE ALL DATA in the local database "${dbName}" (${host}) and reload demo data.`);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise((resolve) => rl.question(`Type the database name (${dbName}) to continue: `, resolve));
  rl.close();
  return answer.trim() === dbName;
}

(async () => {
  if (!(await confirm())) fail("confirmation did not match — nothing was changed.");

  console.log(`\n[1/3] Rebuilding schema in "${dbName}" from prisma/schema.prisma …`);
  prisma(["db", "push", "--force-reset", "--skip-generate", "--accept-data-loss"]);

  const migrations = fs.readdirSync(path.join(backend, "prisma", "migrations"), { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(backend, "prisma", "migrations", d.name, "migration.sql")))
    .map((d) => d.name)
    .sort();
  console.log(`[2/3] Recording ${migrations.length} migrations as applied …`);
  for (const name of migrations) prisma(["migrate", "resolve", "--applied", name]);

  console.log("[3/3] Seeding demo data …");
  execFileSync(process.execPath, [path.join(backend, "prisma", "seed.js")], { cwd: backend, env: process.env, stdio: "inherit" });

  const status = prisma(["migrate", "status"]);
  console.log(/Database schema is up to date/.test(status) ? "\n✓ Database reset complete — schema and migration history are up to date." : `\n⚠ Reset finished but migrate status reports:\n${status}`);
})().catch((err) => {
  console.error("\n✗ db:reset failed:", (err.stderr || err.stdout || err.message || "").toString().split("\n").slice(-6).join("\n"));
  process.exit(1);
});
