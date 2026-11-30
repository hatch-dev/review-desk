const prisma = require("../db/prisma");
const { encrypt, decrypt } = require("./twitterCrypto");

const CLIENT_ID = process.env.TWITTER_CLIENT_ID;
const CLIENT_SECRET = process.env.TWITTER_CLIENT_SECRET;

// Refresh anything expiring in the next 30 minutes — X tokens are short-
// lived, so this window is much tighter than LinkedIn/Instagram's 24h/7d.
const REFRESH_WINDOW_MS = 30 * 60 * 1000;

function basicAuthHeader() {
  return "Basic " + Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64");
}

let isRunning = false;

// ─── Why this file exists in this shape ──────────────────────

async function withAccountLock(accountId, fn) {
  const rows = await prisma.$queryRaw`SELECT pg_try_advisory_lock(${accountId}::bigint) AS locked`;
  const locked = rows?.[0]?.locked === true;
  if (!locked) {
    console.warn(`[twitter-refresh] account ${accountId} is already being refreshed by another process — skipping this cycle`);
    return;
  }
  try {
    await fn();
  } finally {
    await prisma.$queryRaw`SELECT pg_advisory_unlock(${accountId}::bigint)`.catch((err) => {
      console.error(`[twitter-refresh] failed to release advisory lock for account ${accountId}:`, err);
    });
  }
}

async function refreshOneAccount(account) {
  const refreshToken = decrypt(account.refreshTokenEnc);
  let tokenRes, tokenData;
  try {
    tokenRes = await fetch("https://api.twitter.com/2/oauth2/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: basicAuthHeader(),
      },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        client_id: CLIENT_ID,
      }),
    });
    tokenData = await tokenRes.json();
  } catch (err) {
    console.error(`Twitter token refresh network error for account ${account.id}:`, err);
    return; // transient — leave connectionStatus alone, try again next cycle
  }

  if (!tokenRes.ok || !tokenData.access_token) {
    console.error(`Twitter token refresh failed for account ${account.id}:`, tokenData);
    // Marks dead tokens for reconnection without overwriting newer connections.
    if (tokenRes.status === 400 || tokenRes.status === 401) {
      const result = await prisma.twitterAccount.updateMany({
        where: { id: account.id, refreshTokenEnc: account.refreshTokenEnc },
        data: { connectionStatus: "needs_reconnect" },
      });
      if (result.count === 0) {
        console.warn(`[twitter-refresh] account ${account.id}: refresh token had already changed by the time this failure was recorded — leaving connectionStatus untouched`);
      }
    }
    return;
  }

  const now = Date.now();
  // Keeps refreshed X scopes synchronized, reflecting updated permissions automatically.
  const grantedScopes = (tokenData.scope || "").split(/\s+/).filter(Boolean);
  const hasWriteScope = grantedScopes.length ? grantedScopes.includes("tweet.write") : account.grantedScopes?.includes("tweet.write");

  const result = await prisma.twitterAccount.updateMany({
    where: { id: account.id, refreshTokenEnc: account.refreshTokenEnc },
    data: {
      accessTokenEnc: encrypt(tokenData.access_token),
      // Preserves existing refresh token if rotation response omits one.
      refreshTokenEnc: tokenData.refresh_token ? encrypt(tokenData.refresh_token) : account.refreshTokenEnc,
      accessExpiresAt: new Date(now + (tokenData.expires_in || 0) * 1000),
      grantedScopes: tokenData.scope || account.grantedScopes,
      connectionStatus: hasWriteScope ? "connected" : "insufficient_scope",
    },
  });
  if (result.count === 0) {
   
    console.warn(`[twitter-refresh] account ${account.id}: refresh token had already changed by the time this success was recorded — discarding this result`);
  }
}

async function refreshExpiringTokens() {
  if (!CLIENT_ID || !CLIENT_SECRET) return; // not configured yet — skip quietly
  if (isRunning) {
    console.warn("[twitter-refresh] previous refresh cycle is still running — skipping this tick");
    return;
  }
  isRunning = true;

  try {
    const dueBefore = new Date(Date.now() + REFRESH_WINDOW_MS);

    const dueAccounts = await prisma.twitterAccount.findMany({
      where: {
        accessExpiresAt: { lt: dueBefore },
        refreshTokenEnc: { not: null },
        connectionStatus: "connected",
      },
    });

    for (const account of dueAccounts) {
      try {
        await withAccountLock(account.id, () => refreshOneAccount(account));
      } catch (err) {
        console.error(`Twitter token refresh error for account ${account.id}:`, err);
      }
    }
  } finally {
    isRunning = false;
  }
}

// Call once at server startup
function startTwitterTokenRefreshJob() {
  refreshExpiringTokens().catch((err) => console.error("Initial Twitter token refresh failed:", err));
  setInterval(() => {
    refreshExpiringTokens().catch((err) => console.error("Twitter token refresh failed:", err));
  }, 15 * 60 * 1000);
}

module.exports = { startTwitterTokenRefreshJob, refreshExpiringTokens };