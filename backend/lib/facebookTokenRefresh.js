const prisma = require("../db/prisma");
const { encrypt, decrypt } = require("./facebookCrypto");
const { FACEBOOK_VERSION } = require("./facebookVersion");

// Same Meta app credentials used by the Instagram integration — see
// routes/facebook.js for why there's no separate FACEBOOK_APP_ID/SECRET.
const APP_ID = process.env.META_APP_ID;
const APP_SECRET = process.env.META_APP_SECRET;

// Refresh anything expiring in the next 7 days, matching Instagram's window.
const REFRESH_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

async function refreshExpiringTokens() {
  if (!APP_ID || !APP_SECRET) {
    console.warn("[facebook-refresh] META_APP_ID/META_APP_SECRET not set — skipping Facebook token refresh");
    return;
  }

  const dueBefore = new Date(Date.now() + REFRESH_WINDOW_MS);
  const dueAccounts = await prisma.facebookAccount.findMany({
    where: { accessExpiresAt: { lt: dueBefore } },
  });

  for (const account of dueAccounts) {
    try {
      const currentToken = decrypt(account.accessTokenEnc);
      const url = new URL(`https://graph.facebook.com/${FACEBOOK_VERSION}/oauth/access_token`);
      url.searchParams.set("grant_type", "fb_exchange_token");
      url.searchParams.set("client_id", APP_ID);
      url.searchParams.set("client_secret", APP_SECRET);
      url.searchParams.set("fb_exchange_token", currentToken);
      const res = await fetch(url.toString());
      const data = await res.json();
      if (!res.ok || !data.access_token) {
        console.error(`Facebook token refresh failed for account ${account.id}:`, data);
        continue;
      }

      const expiresInSec = data.expires_in || 60 * 24 * 60 * 60;
      await prisma.facebookAccount.update({
        where: { id: account.id },
        data: {
          accessTokenEnc: encrypt(data.access_token),
          accessExpiresAt: new Date(Date.now() + expiresInSec * 1000),
        },
      });

      // Re-derive Page tokens off the freshly refreshed user token so they
      // never silently go stale alongside it.
      const pagesUrl = new URL(`https://graph.facebook.com/${FACEBOOK_VERSION}/me/accounts`);
      pagesUrl.searchParams.set("fields", "id,access_token");
      pagesUrl.searchParams.set("access_token", data.access_token);
      const pagesRes = await fetch(pagesUrl.toString());
      const pagesData = await pagesRes.json();
      if (pagesRes.ok) {
        for (const el of pagesData.data || []) {
          if (!el.id || !el.access_token) continue;
          await prisma.facebookPage.updateMany({
            where: { facebookAccountId: account.id, pageId: el.id },
            data: { pageAccessTokenEnc: encrypt(el.access_token) },
          });
        }
      }
    } catch (err) {
      console.error(`Facebook token refresh error for account ${account.id}:`, err);
    }
  }
}

// Call once at server startup — runs immediately, then every hour.
function startFacebookTokenRefreshJob() {
  refreshExpiringTokens().catch((err) => console.error("Initial Facebook token refresh failed:", err));
  setInterval(() => {
    refreshExpiringTokens().catch((err) => console.error("Facebook token refresh failed:", err));
  }, 60 * 60 * 1000);
}

module.exports = { startFacebookTokenRefreshJob, refreshExpiringTokens };