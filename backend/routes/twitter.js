const router = require("express").Router();
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const prisma = require("../db/prisma");
const { requireAuth, requireAdmin } = require("../middleware/auth");
const { canAccessClient, canAccessProject } = require("../lib/scope");
const { encrypt } = require("../lib/twitterCrypto");
const { publishPromotionToTwitter, TwitterPublishError } = require("../lib/twitterPublish");

// Backstop against overlapping publish requests for the same promotion.
const inFlightPublishes = new Set();

const STATE_SECRET = process.env.JWT_SECRET || "dev_secret";
const CLIENT_ID = process.env.TWITTER_CLIENT_ID;
const CLIENT_SECRET = process.env.TWITTER_CLIENT_SECRET;
const REDIRECT_URI = process.env.TWITTER_REDIRECT_URI;

// Defines the redirect URL for Twitter/X OAuth, separate from the general client URL.
const FRONTEND_URL = (process.env.TWITTER_FRONTEND_URL || process.env.CLIENT_URL || "http://localhost:5173").replace(/\/$/, "");

const SCOPES = ["tweet.read", "tweet.write", "users.read", "offline.access", "media.write"];

function parseIntId(raw) {
  const id = parseInt(raw, 10);
  return Number.isNaN(id) ? null : id;
}

function basicAuthHeader() {
  return "Basic " + Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64");
}

// PKCE helpers — code_verifier is a random unreserved-character string;
// code_challenge is its base64url(SHA-256) per RFC 7636.
function generateCodeVerifier() {
  return crypto.randomBytes(32).toString("base64url");
}
function codeChallengeFromVerifier(verifier) {
  return crypto.createHash("sha256").update(verifier).digest("base64url");
}

// ─── Connect: kick off the OAuth redirect ──────────────────────────────────

router.get("/connect/start", requireAuth, requireAdmin, async (req, res) => {
  const clientId = parseIntId(req.query.clientId);
  if (!clientId) return res.status(400).json({ error: "clientId is required" });
  if (!CLIENT_ID || !REDIRECT_URI) {
    return res.status(500).json({ error: "Twitter/X app is not configured (missing TWITTER_CLIENT_ID / TWITTER_REDIRECT_URI)" });
  }

  const allowed = await canAccessClient(prisma, req.user, clientId);
  if (!allowed) return res.status(403).json({ error: "You don't manage this client" });

  // Optional: lets "Post on X (Twitter)" kick off this same connect flow
  // when no account exists yet, and resume publishing that exact promotion
  // once the callback completes — a bare numeric promotionId is
  // independently re-verified below against this client before being
  // trusted, mirroring routes/linkedin.js / routes/instagram.js exactly.
  let promotionId = parseIntId(req.query.promotionId);
  if (promotionId) {
    const promotion = await prisma.promotion.findUnique({
      where: { id: promotionId },
      select: {
        projectId: true,
        project: { select: { clientId: true, projectClients: { select: { clientId: true } } } },
      },
    });
    const promoClientIds = promotion
      ? [promotion.project?.clientId, ...((promotion.project?.projectClients || []).map((pc) => pc.clientId))].filter((cid) => cid != null)
      : [];
    const belongsToClient = promoClientIds.includes(clientId);
    const userCanAccessPromotion = promotion ? await canAccessProject(prisma, req.user, promotion.projectId) : false;
    if (!belongsToClient || !userCanAccessPromotion) promotionId = null; // drop silently; connect still proceeds
  }

  const codeVerifier = generateCodeVerifier();
  const codeChallenge = codeChallengeFromVerifier(codeVerifier);
  const state = jwt.sign(
    { clientId, adminId: req.user.id, promotionId: promotionId || null, codeVerifier },
    STATE_SECRET,
    { expiresIn: "10m" }
  );

  const url = new URL("https://twitter.com/i/oauth2/authorize");
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", CLIENT_ID);
  url.searchParams.set("redirect_uri", REDIRECT_URI);
  url.searchParams.set("scope", SCOPES.join(" "));
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");

  res.json({ authorizeUrl: url.toString() });
});

// ─── Callback: exchange code, confirm the account ──────────────────────────
router.get("/connect/callback", async (req, res) => {
  const { code, state, error, error_description } = req.query;

  // Try to resolve the signed state up front — X echoes `state` back even
  // when the user cancels/denies, so both the success and failure paths can
  // return to the exact promotion that started the connection.
  let statePayload = null;
  if (state) {
    try {
      statePayload = jwt.verify(state, STATE_SECRET);
    } catch {
      statePayload = null; // invalid/expired — surfaced as an error below
    }
  }
  const promotionId = statePayload?.promotionId || null;
  const returnPath = promotionId ? `/promotions/${promotionId}` : "/clients";

  const failRedirect = (message) => {
    const url = new URL(`${FRONTEND_URL}${returnPath}`);
    url.searchParams.set("twitter_error", message);
    return res.redirect(url.toString());
  };

  if (error) return failRedirect(error_description || error);
  if (!code || !state) return failRedirect("Missing code or state from X (Twitter)");
  if (!statePayload) return failRedirect("This connection link expired — please try connecting again");

  const { clientId, codeVerifier } = statePayload;

  try {
    // Exchange the one-time code for tokens — confidential client, so this
    // uses HTTP Basic auth (client_id:client_secret) *and* the PKCE
    // code_verifier together, as X requires for a server-side app.
    const tokenRes = await fetch("https://api.twitter.com/2/oauth2/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: basicAuthHeader(),
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: REDIRECT_URI,
        client_id: CLIENT_ID,
        code_verifier: codeVerifier,
      }),
    });
    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.access_token) {
      console.error("Twitter token exchange failed:", tokenData);
      return failRedirect("X (Twitter) didn't return an access token");
    }

    const { access_token, refresh_token, expires_in, scope: grantedScopeRaw } = tokenData;

    const grantedScopes = (grantedScopeRaw || "").split(/\s+/).filter(Boolean);
    const hasWriteScope = grantedScopes.includes("tweet.write");

    // Confirm who we just connected.
    const profileRes = await fetch(
      `https://api.twitter.com/2/users/me?user.fields=profile_image_url,username,name`,
      { headers: { Authorization: `Bearer ${access_token}` } }
    );
    const profileData = await profileRes.json();
    const profile = profileData.data;
    if (!profileRes.ok || !profile?.id) {
      console.error("Twitter userinfo failed:", profileData);
      return failRedirect("Could not confirm the connected X (Twitter) account");
    }

    const now = Date.now();
    const connectionStatus = hasWriteScope ? "connected" : "insufficient_scope";
    const account = await prisma.twitterAccount.upsert({
      where: {
        // one row per (client, X user) so reconnecting refreshes tokens instead of duplicating
        clientId_twitterUserId: { clientId, twitterUserId: profile.id },
      },
      update: {
        username: profile.username || null,
        name: profile.name || null,
        profileImageUrl: profile.profile_image_url || null,
        accessTokenEnc: encrypt(access_token),
        refreshTokenEnc: refresh_token ? encrypt(refresh_token) : null,
        accessExpiresAt: new Date(now + (expires_in || 0) * 1000),
        grantedScopes: grantedScopeRaw || null,
        connectionStatus,
      },
      create: {
        clientId,
        twitterUserId: profile.id,
        username: profile.username || null,
        name: profile.name || null,
        profileImageUrl: profile.profile_image_url || null,
        accessTokenEnc: encrypt(access_token),
        refreshTokenEnc: refresh_token ? encrypt(refresh_token) : null,
        accessExpiresAt: new Date(now + (expires_in || 0) * 1000),
        grantedScopes: grantedScopeRaw || null,
        connectionStatus,
        connectedById: statePayload.adminId,
      },
    });

    console.log(`[twitter-connect] clientId=${clientId} twitterAccountId=${account.id} twitterUserId=${profile.id} writeScopeGranted=${hasWriteScope}`);

    if (!hasWriteScope) {
      const url = new URL(`${FRONTEND_URL}${returnPath}`);
      url.searchParams.set(
        "twitter_error",
        "Connected, but this X app only granted read access. In the X Developer Portal, set User authentication settings → App permissions to \"Read and write\", then reconnect this account."
      );
      return res.redirect(url.toString());
    }

    const url = new URL(`${FRONTEND_URL}${returnPath}`);
    url.searchParams.set("twitter_connected", account.id);
    return res.redirect(url.toString());
  } catch (err) {
    console.error(err);
    return failRedirect("Something went wrong connecting X (Twitter)");
  }
});

// GET /api/twitter/accounts?clientId=123 — list connected accounts (never includes tokens)
router.get("/accounts", requireAuth, async (req, res) => {
  const clientId = parseIntId(req.query.clientId);
  if (!clientId) return res.status(400).json({ error: "clientId is required" });

  const allowed = await canAccessClient(prisma, req.user, clientId);
  if (!allowed) return res.status(403).json({ error: "You don't manage this client" });

  try {
    const accounts = await prisma.twitterAccount.findMany({
      where: { clientId },
      orderBy: { createdAt: "desc" },
    });

    res.json(accounts.map((a) => ({
      id: a.id,
      username: a.username,
      name: a.name,
      profileImageUrl: a.profileImageUrl,
      connectionStatus: a.connectionStatus,
      accessExpiresAt: a.accessExpiresAt,
      createdAt: a.createdAt,
    })));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// DELETE /api/twitter/accounts/:id — disconnect
router.delete("/accounts/:id", requireAuth, requireAdmin, async (req, res) => {
  const id = parseIntId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid account id" });

  try {
    const account = await prisma.twitterAccount.findUnique({ where: { id } });
    if (!account) return res.status(404).json({ error: "X (Twitter) account not found" });

    const allowed = await canAccessClient(prisma, req.user, account.clientId);
    if (!allowed) return res.status(403).json({ error: "You don't manage this client" });

    await prisma.twitterAccount.delete({ where: { id } }); // promotions referencing it are set null
    res.json({ success: true });
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "X (Twitter) account not found" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── Publish: manual "Post on X (Twitter)" button ──────────────────────────
router.post("/promotions/:id/publish", requireAuth, requireAdmin, async (req, res) => {
  const promotionId = parseIntId(req.params.id);
  if (!promotionId) return res.status(400).json({ error: "Invalid promotion id" });

  const accountId = parseIntId(req.body.accountId);

  try {
    const promotion = await prisma.promotion.findUnique({
      where: { id: promotionId },
      select: { id: true, projectId: true },
    });
    if (!promotion) return res.status(404).json({ error: "Promotion not found" });

    const allowed = await canAccessProject(prisma, req.user, promotion.projectId);
    if (!allowed) return res.status(403).json({ error: "You don't manage this project's client" });

    if (inFlightPublishes.has(promotionId)) {
      return res.status(409).json({
        error: "PUBLISH_IN_PROGRESS",
        message: "An X (Twitter) publish is already in progress for this promotion.",
      });
    }
    inFlightPublishes.add(promotionId);

    try {
      const result = await publishPromotionToTwitter(promotionId, accountId);
      res.json({ success: true, postId: result.postId });
    } finally {
      inFlightPublishes.delete(promotionId);
    }
  } catch (err) {
    // A normalized, safe code + human message is what normally reaches the
    // frontend. TEMPORARY (per current debugging request): also include the
    // raw X API response (status/body/endpoint/request id) as `debug` so
    // the actual X error is visible without needing server log access.
    // This route already requires an authenticated admin (requireAuth +
    // requireAdmin above) — remove this `debug` field once the underlying
    // issue is confirmed fixed, since it exposes X's raw response text.
    console.error(`[twitter-publish] FAILED promotion ${promotionId}:`, err);
    const code = err instanceof TwitterPublishError ? err.code : "GENERIC_TWITTER_ERROR";
    const message = err.message || "Failed to post to X (Twitter)";
    const debug = err instanceof TwitterPublishError ? err.debug : null;
    res.status(400).json({ error: code, message, ...(debug ? { debug } : {}) });
  }
});

module.exports = router;