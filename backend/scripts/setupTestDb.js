// Creates (or resets) an isolated PostgreSQL database for automated tests,
// builds the schema from prisma/schema.prisma and seeds the demo accounts.
//
//   node scripts/setupTestDb.js            # create if missing, sync schema, seed
//   node scripts/setupTestDb.js --reset    # drop + recreate first
//
// The test DB lives on the same server as DATABASE_URL but under a separate
// name (TEST_DB_NAME, default "review_desk_test"), so tests never touch real
// data. Refuses to run against a database whose name doesn't contain "test".
//
// Why `prisma db push` and not `migrate deploy`: the migration history cannot
// currently build a fresh database (some migrations re-add columns / enum
// values that earlier ones already created — existing databases were fixed by
// hand). schema.prisma is the schema the application code actually uses, so
// tests run against exactly that. See qa/README.md → "Known issues".
require("dotenv").config();
const { execSync } = require("child_process");
const path = require("path");
const { Client } = require("pg");

const reset = process.argv.includes("--reset");
const source = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
if (!source) {
  console.error("DATABASE_URL (or TEST_DATABASE_URL) is not set.");
  process.exit(1);
}

const url = new URL(source);
const testDbName = process.env.TEST_DATABASE_URL ? url.pathname.slice(1) : (process.env.TEST_DB_NAME || "review_desk_test");
if (!/test/i.test(testDbName)) {
  console.error(`Refusing to use "${testDbName}" — the test database name must contain "test".`);
  process.exit(1);
}

const adminUrl = new URL(url.toString());
adminUrl.pathname = "/postgres";
adminUrl.search = "";
const testUrl = new URL(url.toString());
testUrl.pathname = `/${testDbName}`;

(async () => {
  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  const exists = (await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [testDbName])).rowCount > 0;
  if (exists && reset) {
    await admin.query(`DROP DATABASE "${testDbName}" WITH (FORCE)`);
    console.log(`Dropped ${testDbName}`);
  }
  if (!exists || reset) {
    await admin.query(`CREATE DATABASE "${testDbName}"`);
    console.log(`Created ${testDbName}`);
  } else {
    console.log(`${testDbName} already exists`);
  }
  await admin.end();

  const env = { ...process.env, DATABASE_URL: testUrl.toString() };
  const cwd = path.join(__dirname, "..");
  execSync("npx prisma db push --skip-generate --accept-data-loss", { cwd, env, stdio: "inherit" });
  execSync("node prisma/seed.js", { cwd, env, stdio: "inherit" });
  console.log(`\nTest database ready: ${testDbName}`);
})().catch((err) => {
  console.error("Test DB setup failed:", err.message);
  process.exit(1);
});
