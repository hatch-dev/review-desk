// Starts the real API (server.js) in an isolated test configuration:
//   - database: the test DB created by scripts/setupTestDb.js
//   - port:     TEST_PORT (default 4011), so it never clashes with `npm run dev`
//   - every external integration disabled (no e-mail, S3, social, Google or
//     paid SEO API calls can happen from tests)
//
//   node scripts/setupTestDb.js --reset && node scripts/startTestServer.js
//
// dotenv never overrides variables that are already set, so blanking them
// here wins over whatever backend/.env contains.
require("dotenv").config();

const source = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
if (!source) {
  console.error("DATABASE_URL (or TEST_DATABASE_URL) is not set.");
  process.exit(1);
}
const url = new URL(source);
if (!process.env.TEST_DATABASE_URL) url.pathname = `/${process.env.TEST_DB_NAME || "review_desk_test"}`;
if (!/test/i.test(url.pathname)) {
  console.error(`Refusing to start: "${url.pathname.slice(1)}" is not a test database.`);
  process.exit(1);
}

process.env.DATABASE_URL = url.toString();
process.env.PORT = process.env.TEST_PORT || "4011";
process.env.JWT_SECRET = process.env.TEST_JWT_SECRET || "review-desk-test-secret";
process.env.CLIENT_URLS = process.env.TEST_CLIENT_URLS || "http://localhost:5180";

const DISABLED = [
  "SMTP_HOST", "SMTP_USER", "SMTP_PASS",
  "GMAIL_USER", "GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN",
  "ACCESS_KEY_ID", "ACCESS_KEY_SECRET", "S3_BUCKET_NAME",
  "LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET", "LINKEDIN_TOKEN_ENC_KEY",
  "META_APP_ID", "META_APP_SECRET", "INSTAGRAM_TOKEN_ENC_KEY",
  "FACEBOOK_APP_ID", "FACEBOOK_APP_SECRET", "FACEBOOK_CONFIG_ID",
  "TWITTER_CLIENT_ID", "TWITTER_CLIENT_SECRET", "TWITTER_TOKEN_ENC_KEY",
  "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_TOKEN_ENC_KEY",
  "SERPAPI_KEY", "CRAWLY_API_KEY", "GEMINI_API_KEY", "OPEN_PAGERANK_API_KEY", "KEYWORDS_EVERYWHERE_API_KEY",
];
for (const key of DISABLED) process.env[key] = "";

console.log(`[test-server] DB=${url.pathname.slice(1)} PORT=${process.env.PORT} — external integrations disabled`);
require("../server");
