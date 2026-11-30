// Refreshes Instagram long-lived access tokens shortly before they expire —
// Meta's long-lived tokens last 60 days and must be actively refreshed via
// graph.instagram.com (there's no separate refresh token, unlike LinkedIn).
// Runs on a plain interval, same pattern as lib/linkedinTokenRefresh.js.
const prisma = require("../db/prisma");
const { encrypt, decrypt } = require("./instagramCrypto");

// Refresh anything expiring in the next 7 days — Meta requires the token to
// already be at least 24h old, so a wide window keeps this from ever racing
// a fresh connection's very first refresh attempt.
const REFRESH_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const MIN_TOKEN_AGE_MS = 24 * 60 * 60 * 1000;

async function refreshExpiringTokens() {
  const dueBefore = new Date(Date.now() + REFRESH_WINDOW_MS);
  const oldEnough = new Date(Date.now() - MIN_TOKEN_AGE_MS);

  const dueAccounts = await prisma.instagramAccount.findMany({
    where: { tokenExpiresAt: { lt: dueBefore }, updatedAt: { lt: oldEnough } },
  });

  for (const account of dueAccounts) {
    try {
      const currentToken = decrypt(account.accessTokenEnc);
      const url = `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(currentToken)}`;
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok || !data.access_token) {
        console.error(`Instagram token refresh failed for account ${account.id}:`, data);
        continue;
      }

      await prisma.instagramAccount.update({
        where: { id: account.id },
        data: {
          accessTokenEnc: encrypt(data.access_token),
          tokenExpiresAt: new Date(Date.now() + (data.expires_in || 0) * 1000),
        },
      });
    } catch (err) {
      console.error(`Instagram token refresh error for account ${account.id}:`, err);
    }
  }
}

// Call once at server startup — runs immediately, then every hour.
function startInstagramTokenRefreshJob() {
  refreshExpiringTokens().catch((err) => console.error("Initial Instagram token refresh failed:", err));
  setInterval(() => {
    refreshExpiringTokens().catch((err) => console.error("Instagram token refresh failed:", err));
  }, 60 * 60 * 1000);
}

module.exports = { startInstagramTokenRefreshJob, refreshExpiringTokens };
