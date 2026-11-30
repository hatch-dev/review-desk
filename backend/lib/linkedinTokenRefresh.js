// Refreshes LinkedIn access tokens shortly before they expire, using the
// stored refresh token — so a connected account never silently breaks
// mid-cycle. Runs on a plain interval (no queue/redis needed for this).
const prisma = require("../db/prisma");
const { encrypt, decrypt } = require("./linkedinCrypto");

const CLIENT_ID = process.env.LINKEDIN_CLIENT_ID;
const CLIENT_SECRET = process.env.LINKEDIN_CLIENT_SECRET;

// Refresh anything expiring in the next 24h.
const REFRESH_WINDOW_MS = 24 * 60 * 60 * 1000;

async function refreshExpiringTokens() {
  if (!CLIENT_ID || !CLIENT_SECRET) return; // not configured yet — skip quietly

  const dueBefore = new Date(Date.now() + REFRESH_WINDOW_MS);

  const dueAccounts = await prisma.linkedInAccount.findMany({
    where: {
      accessExpiresAt: { lt: dueBefore },
      refreshTokenEnc: { not: null },
      OR: [{ refreshExpiresAt: null }, { refreshExpiresAt: { gt: new Date() } }],
    },
  });

  for (const account of dueAccounts) {
    try {
      const refreshToken = decrypt(account.refreshTokenEnc);
      const tokenRes = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: refreshToken,
          client_id: CLIENT_ID,
          client_secret: CLIENT_SECRET,
        }),
      });
      const tokenData = await tokenRes.json();
      if (!tokenRes.ok || !tokenData.access_token) {
        console.error(`LinkedIn token refresh failed for account ${account.id}:`, tokenData);
        continue;
      }

      const now = Date.now();
      await prisma.linkedInAccount.update({
        where: { id: account.id },
        data: {
          accessTokenEnc: encrypt(tokenData.access_token),
          refreshTokenEnc: tokenData.refresh_token ? encrypt(tokenData.refresh_token) : account.refreshTokenEnc,
          accessExpiresAt: new Date(now + (tokenData.expires_in || 0) * 1000),
          refreshExpiresAt: tokenData.refresh_token_expires_in
            ? new Date(now + tokenData.refresh_token_expires_in * 1000)
            : account.refreshExpiresAt,
        },
      });
    } catch (err) {
      console.error(`LinkedIn token refresh error for account ${account.id}:`, err);
    }
  }
}

// Call once at server startup — runs immediately, then every hour.
function startLinkedInTokenRefreshJob() {
  refreshExpiringTokens().catch((err) => console.error("Initial LinkedIn token refresh failed:", err));
  setInterval(() => {
    refreshExpiringTokens().catch((err) => console.error("LinkedIn token refresh failed:", err));
  }, 60 * 60 * 1000);
}

module.exports = { startLinkedInTokenRefreshJob, refreshExpiringTokens };
