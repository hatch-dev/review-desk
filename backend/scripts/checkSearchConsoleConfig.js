#!/usr/bin/env node
// ReviewDesk — Google Search Console configuration check.
// Run from the backend root:
//
//   node scripts/checkSearchConsoleConfig.js                 check .env (no network)
//   node scripts/checkSearchConsoleConfig.js --generate-key  print a NEW GOOGLE_TOKEN_ENC_KEY
//   node scripts/checkSearchConsoleConfig.js --live          also ask Google whether the
//                                                            Client ID / Secret pair is valid
//   node scripts/checkSearchConsoleConfig.js --db            also check the saved office account row
//
// Secrets are never printed — only whether they are present/valid.
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });
const crypto = require("crypto");

const EXPECTED_REDIRECT_URI = "https://cloud.hatch2web.com/review-desk/api/search-console/callback";
const EXPECTED_FRONTEND_URL = "https://cloud.hatch2web.com/review-desk";

const args = new Set(process.argv.slice(2));
let problems = 0;
const ok = (msg) => console.log(`  OK    ${msg}`);
const bad = (msg) => { problems += 1; console.log(`  FIX   ${msg}`); };
const warn = (msg) => console.log(`  WARN  ${msg}`);

function newKey() {
  return crypto.randomBytes(32).toString("base64");
}

if (args.has("--generate-key")) {
  console.log("\nNew GOOGLE_TOKEN_ENC_KEY for ReviewDesk (put it ONLY in the ReviewDesk .env):\n");
  console.log(`GOOGLE_TOKEN_ENC_KEY=${newKey()}\n`);
  console.log("Set it once, BEFORE connecting the Google account. Changing it later makes the");
  console.log("saved Google authorization unreadable, and the Google account must be reconnected.\n");
  process.exit(0);
}

async function main() {
  console.log("\nReviewDesk · Google Search Console configuration\n");

  const id = (process.env.GOOGLE_CLIENT_ID || "").trim();
  if (!id) bad("GOOGLE_CLIENT_ID is missing");
  else if (!id.endsWith(".apps.googleusercontent.com")) bad("GOOGLE_CLIENT_ID does not look like a Google OAuth client id (*.apps.googleusercontent.com)");
  else ok("GOOGLE_CLIENT_ID is set");

  const secret = (process.env.GOOGLE_CLIENT_SECRET || "").trim();
  if (!secret) bad("GOOGLE_CLIENT_SECRET is missing");
  else ok("GOOGLE_CLIENT_SECRET is set");

  const redirect = (process.env.GOOGLE_REDIRECT_URI || "").trim();
  if (!redirect) bad(`GOOGLE_REDIRECT_URI is missing — set it to ${EXPECTED_REDIRECT_URI}`);
  else if (/\/promodash\//i.test(redirect)) bad(`GOOGLE_REDIRECT_URI points to Promodash — ReviewDesk must use ${EXPECTED_REDIRECT_URI}`);
  else if (redirect !== EXPECTED_REDIRECT_URI) bad(`GOOGLE_REDIRECT_URI is "${redirect}" — expected exactly ${EXPECTED_REDIRECT_URI}`);
  else ok(`GOOGLE_REDIRECT_URI = ${redirect}`);

  const front = (process.env.GOOGLE_FRONTEND_URL || "").trim().replace(/\/$/, "");
  if (!front) bad(`GOOGLE_FRONTEND_URL is missing — set it to ${EXPECTED_FRONTEND_URL} (otherwise Google sends users back to CLIENT_URL, which may not include /review-desk)`);
  else if (/\/promodash/i.test(front)) bad(`GOOGLE_FRONTEND_URL points to Promodash — expected ${EXPECTED_FRONTEND_URL}`);
  else if (front !== EXPECTED_FRONTEND_URL) warn(`GOOGLE_FRONTEND_URL is "${front}" — expected ${EXPECTED_FRONTEND_URL}`);
  else ok(`GOOGLE_FRONTEND_URL = ${front}`);

  const rawKey = process.env.GOOGLE_TOKEN_ENC_KEY || "";
  if (!rawKey) bad("GOOGLE_TOKEN_ENC_KEY is missing — generate one: node scripts/checkSearchConsoleConfig.js --generate-key");
  else if (Buffer.from(rawKey, "base64").length !== 32) bad("GOOGLE_TOKEN_ENC_KEY must be 32 random bytes, base64-encoded (use --generate-key)");
  else {
    ok("GOOGLE_TOKEN_ENC_KEY is a valid 32-byte key");
    const { encrypt, decrypt } = require("../lib/googleCrypto");
    const probe = crypto.randomBytes(8).toString("hex");
    if (decrypt(encrypt(probe)) === probe) ok("Token encryption round-trip works");
    else bad("Token encryption round-trip failed");
  }

  if (!process.env.JWT_SECRET) warn("JWT_SECRET is not set — OAuth state would be signed with a dev fallback");

  const { missingConfig } = require("../lib/googleSearchConsole");
  const missing = missingConfig();
  if (missing.length) bad(`Server-side check still reports: ${missing.join(", ")}`);

  if (args.has("--live") && id && secret) {
    // A deliberately invalid code: Google answers "invalid_grant" when the
    // client id/secret pair is valid, "invalid_client" when it is not.
    try {
      const res = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code", code: "config-check-invalid-code",
          redirect_uri: redirect || EXPECTED_REDIRECT_URI, client_id: id, client_secret: secret,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.error === "invalid_grant") ok("Google accepted the Client ID / Client Secret pair");
      else if (data.error === "invalid_client" || data.error === "unauthorized_client") bad("Google rejected GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET (invalid_client)");
      else if (data.error === "redirect_uri_mismatch") bad(`Add ${EXPECTED_REDIRECT_URI} under "Authorized redirect URIs" on this OAuth client in Google Cloud Console`);
      else warn(`Google answered: ${data.error || res.status} — check the OAuth client in Google Cloud Console`);
    } catch (e) {
      warn(`Could not reach Google from this server: ${e.message}`);
    }
  }

  if (args.has("--db")) {
    const prisma = require("../db/prisma");
    try {
      const account = await prisma.seoGoogleAccount.findFirst({ orderBy: { updatedAt: "desc" } });
      if (!account) warn("No office Google account saved yet — open any SEO project → Search Console → Connect (needed once)");
      else if (account.connectionStatus !== "connected") warn(`Saved office account ${account.googleAccountEmail || ""} needs attention: ${account.connectionStatus}`);
      else ok(`Office Google account saved: ${account.googleAccountEmail || "(email unknown)"}`);
      const withProperty = await prisma.seoSearchConsoleConnection.count({ where: { propertyUrl: { not: null } } });
      ok(`${withProperty} SEO project(s) have a Search Console property selected`);
    } catch (e) {
      bad(`Database check failed (did you run "npx prisma migrate deploy"?): ${e.message}`);
    } finally {
      await prisma.$disconnect().catch(() => {});
    }
  }

  console.log(problems ? `\n${problems} item(s) to fix.\n` : "\nAll good — Search Console is configured for ReviewDesk.\n");
  process.exit(problems ? 1 : 0);
}

main();
