#!/usr/bin/env node
// ReviewDesk — ONE-TIME Google Search Console authorization (developer only).
//
// Why this exists: GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET identify the app,
// but Google only returns a client's Search Console data after the office
// Google account has approved the app ONCE. This script does that approval
// outside the app UI, so the SEO page only ever shows "Run Search Console".
//
// Run from the backend root, on the ReviewDesk server:
//
//   node scripts/connectSearchConsole.js            prints the one-time Google link
//   node scripts/connectSearchConsole.js --status   shows the saved office account
//   node scripts/connectSearchConsole.js --force    new link even if already connected
//                                                   (renew / switch Google account)
//
// Open the printed link in a browser, sign in with the OFFICE Google account
// and click Allow. Google returns to
//   https://cloud.hatch2web.com/review-desk/api/search-console/callback
// which saves the encrypted refresh token (GOOGLE_TOKEN_ENC_KEY) in the
// database. Nothing secret is printed by this script. The link expires in 30 min.
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });

const { buildSetupAuthorizeUrl, helpers } = require("../lib/seoSearchConsoleRoutes");

const args = new Set(process.argv.slice(2));

async function savedAccount() {
  try {
    const prisma = require("../db/prisma");
    const account = await prisma.seoGoogleAccount.findFirst({ orderBy: { updatedAt: "desc" } });
    await prisma.$disconnect().catch(() => {});
    return { account };
  } catch (e) {
    return { error: e.message };
  }
}

async function main() {
  const { configured, missing } = helpers.configState();
  if (!configured) {
    console.error(`\nSearch Console is not configured. Missing in .env: ${missing.join(", ")}`);
    console.error("Run: node scripts/checkSearchConsoleConfig.js\n");
    process.exit(1);
  }
  if (/\/promodash\//i.test(process.env.GOOGLE_REDIRECT_URI || "")) {
    console.error("\nGOOGLE_REDIRECT_URI points to Promodash. ReviewDesk must use:");
    console.error("https://cloud.hatch2web.com/review-desk/api/search-console/callback\n");
    process.exit(1);
  }

  const { account, error } = await savedAccount();
  if (error) {
    console.error(`\nCould not read the database (${error}). Did you run "npx prisma migrate deploy"?\n`);
    process.exit(1);
  }

  if (args.has("--status")) {
    if (!account) console.log("\nNo office Google account saved yet. Run this script without --status.\n");
    else console.log(`\nSaved office Google account: ${account.googleAccountEmail || "(email unknown)"}\nStatus: ${account.connectionStatus}${account.lastError ? `\nLast error: ${account.lastError}` : ""}\nSaved at: ${account.updatedAt.toISOString()}\n`);
    process.exit(0);
  }

  const canAutoSetup = account && /auth\/webmasters(\s|$)/.test(account.grantedScopes || "") && /auth\/siteverification/.test(account.grantedScopes || "");
  if (account && account.connectionStatus === helpers.STATUS.CONNECTED && !args.has("--force")) {
    console.log(`\nAlready connected as ${account.googleAccountEmail || "(email unknown)"} — nothing to do.`);
    if (!canAutoSetup) {
      console.log("NOTE: this account is read-only. To let SEO users add + verify new websites from Review Desk,");
      console.log("run once:  node scripts/connectSearchConsole.js --force  (same account, allow all permissions).");
    }
    console.log("SEO projects can use \"Run Search Console\" right away.");
    console.log("To renew or switch the Google account: node scripts/connectSearchConsole.js --force\n");
    process.exit(0);
  }

  console.log("\nOpen this link in a browser, sign in with the OFFICE Google account, and click Allow.");
  console.log("Allow ALL requested permissions (view + manage Search Console, site verification) so new");
  console.log("websites can be added and verified from Review Desk:\n");
  console.log(buildSetupAuthorizeUrl());
  console.log("\nAfter Google shows \"Google Search Console connected\", you're done. (Link valid for 30 minutes.)\n");
}

main();
