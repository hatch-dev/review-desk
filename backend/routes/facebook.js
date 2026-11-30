// Facebook integration — Connect (Facebook Login for Business OAuth) + Page
// sync + Publish. Mirrors routes/linkedin.js and routes/instagram.js as
// closely as the platforms' actual APIs allow.
const router = require("express").Router();
const jwt = require("jsonwebtoken");
const prisma = require("../db/prisma");
const { requireAuth, requireAdmin } = require("../middleware/auth");
const { canAccessClient, canAccessProject } = require("../lib/scope");
const { encrypt, decrypt } = require("../lib/facebookCrypto");
const { publishPromotionToFacebook, FacebookPublishError } = require("../lib/facebookPublish");
const { FACEBOOK_VERSION } = require("../lib/facebookVersion");

// Backstop against overlapping publish requests for the same promotion.
const inFlightPublishes = new Set();

const STATE_SECRET = process.env.JWT_SECRET || "dev_secret";
// Reuses the same Meta app credentials already configured for Instagram —
// Facebook Pages and Instagram both live under one Meta App, so there's
// only ever one client_id / client_secret pair for the whole Meta
// integration. Do NOT introduce FACEBOOK_APP_ID / FACEBOOK_APP_SECRET here.
const APP_ID = process.env.META_APP_ID;
const APP_SECRET = process.env.META_APP_SECRET;
// Must exactly match the "Valid OAuth Redirect URI" configured on the
// "ReviewDesk Facebook Integrate" app in the Meta App Dashboard, e.g.
// https://cloud.hatch2web.com/review-desk/api/facebook/callback — note this
// route is mounted at /callback (not /connect/callback like LinkedIn/
// Instagram) specifically so the path matches that already-registered URI.
const REDIRECT_URI = process.env.FACEBOOK_REDIRECT_URI;

// Defines the redirect URL for Facebook OAuth, separate from the general client URL.
const FRONTEND_URL = (process.env.FACEBOOK_FRONTEND_URL || process.env.CLIENT_URL || "http://localhost:5173").replace(/\/$/, "");

// The Configuration ID for the "Facebook Login for Business" configuration
// set up in the Meta App Dashboard (App > Facebook Login for Business >
// Configurations). When a Business configuration is used, Meta requires
// config_id to be sent instead of scope — the permissions themselves
// (pages_show_list, pages_read_engagement, pages_manage_posts,
// pages_manage_engagement, business_management) are defined on the
// configuration itself, not passed on every request. See
// https://developers.facebook.com/docs/facebook-login/facebook-login-for-business
const CONFIG_ID = process.env.FACEBOOK_CONFIG_ID;

// Fallback scopes — only used if FACEBOOK_CONFIG_ID isn't set, i.e. classic
// (non-Business) Facebook Login. pages_show_list + pages_read_engagement let
// us enumerate the Pages and their basic info; pages_manage_posts and
// pages_manage_engagement are what actually allow publishing and managing
// engagement on posts; business_management is required to surface Pages
// owned by a Business Manager.
const SCOPES = ["pages_show_list", "pages_read_engagement", "pages_manage_posts", "pages_manage_engagement", "business_management"];

// ─── Startup sanity check ───────────────────────────────────────────────────
// Runs once when this route file is required (server boot). Surfaces
// misconfiguration immediately in `pm2 logs` instead of only failing when a
// user clicks "Connect Facebook" — this is exactly the check that would have
// caught the PLATFORM_INVALID_APP_ID issue (client_id coming through as the
// literal string "undefined") before it ever reached a browser. Never logs
// the actual secret value, only whether it's present.
if (!APP_ID) {
  console.warn("[facebook] META_APP_ID is not set — Connect Facebook will fail with PLATFORM_INVALID_APP_ID");
} else if (!/^\d+$/.test(APP_ID)) {
  console.warn(`[facebook] META_APP_ID does not look like a valid numeric App ID (got: "${APP_ID}") — check .env for stray quotes, inline comments, or trailing whitespace on that line`);
} else {
  console.log(`[facebook] META_APP_ID loaded OK (${APP_ID.slice(0, 4)}...${APP_ID.slice(-4)})`);
}
if (!APP_SECRET) console.warn("[facebook] META_APP_SECRET is not set — token exchange will fail");
if (!REDIRECT_URI) console.warn("[facebook] FACEBOOK_REDIRECT_URI is not set — Connect Facebook will fail");
if (!CONFIG_ID) console.warn("[facebook] FACEBOOK_CONFIG_ID is not set — falling back to plain scope-based OAuth instead of the Facebook Login for Business configuration");

function parseIntId(raw) {
  const id = parseInt(raw, 10);
  return Number.isNaN(id) ? null : id;
}

// ─── Connect: kick off the OAuth redirect ──────────────────────────────────

router.get("/connect/start", requireAuth, requireAdmin, async (req, res) => {
  const clientId = parseIntId(req.query.clientId);
  if (!clientId) return res.status(400).json({ error: "clientId is required" });
  if (!APP_ID || !REDIRECT_URI) {
    return res.status(500).json({ error: "Facebook app is not configured (missing META_APP_ID / FACEBOOK_REDIRECT_URI)" });
  }

  const allowed = await canAccessClient(prisma, req.user, clientId);
  if (!allowed) return res.status(403).json({ error: "You don't manage this client" });

  // Optional: lets "Post on Facebook" kick off this same connect flow when
  // no account exists yet, and resume publishing that exact promotion once
  // the callback completes. Only a bare numeric promotionId is ever
  // accepted — never a URL — and it's independently re-verified below to
  // actually belong to this client and be accessible by this admin before
  // being trusted, so a forged id can't be used to steer the OAuth return
  // elsewhere. Mirrors routes/linkedin.js and routes/instagram.js.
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

  // Uses a signed, short-lived state token to securely resume the OAuth flow.
  const state = jwt.sign({ clientId, adminId: req.user.id, promotionId: promotionId || null }, STATE_SECRET, { expiresIn: "10m" });

  const url = new URL(`https://www.facebook.com/${FACEBOOK_VERSION}/dialog/oauth`);
  url.searchParams.set("client_id", APP_ID);
  url.searchParams.set("redirect_uri", REDIRECT_URI);
  url.searchParams.set("state", state);
  url.searchParams.set("response_type", "code");
  if (CONFIG_ID) {
    // Facebook Login for Business: permissions are defined on the
    // configuration itself, so config_id replaces scope entirely. Sending
    // both is against Meta's guidance, so scope is intentionally omitted.
    url.searchParams.set("config_id", CONFIG_ID);
  } else {
    url.searchParams.set("scope", SCOPES.join(","));
  }

  // App IDs and config IDs aren't secret (Facebook echoes both back in the
  // browser URL bar during login), so logging the full authorize URL here is
  // safe and lets you confirm exactly what was sent without needing to
  // patch in a temporary console.log — e.g. `pm2 logs ... | grep facebook`.
  console.log(`[facebook] connect/start → ${url.toString()}`);
  res.json({ authorizeUrl: url.toString() });
});

// ─── Callback: exchange code, list Pages, store the connection ────────────
// Mounted so this handles /api/facebook/callback — matching the exact
// redirect URI already registered for the "ReviewDesk Facebook Integrate"
// app (see REDIRECT_URI above), unlike LinkedIn/Instagram's /connect/callback.
router.get("/callback", async (req, res) => {
  const { code, state, error, error_description, error_reason } = req.query;

  // Try to resolve the signed state up front — Meta echoes `state` back even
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
    url.searchParams.set("facebook_error", message);
    return res.redirect(url.toString());
  };

  if (error) return failRedirect(error_description || error_reason || error);
  if (!code || !state) return failRedirect("Missing code or state from Facebook");
  if (!statePayload) return failRedirect("This connection link expired — please try connecting again");

  const { clientId } = statePayload;

  try {
    // Exchange the one-time code for a short-lived user token.
    const shortUrl = new URL(`https://graph.facebook.com/${FACEBOOK_VERSION}/oauth/access_token`);
    shortUrl.searchParams.set("client_id", APP_ID);
    shortUrl.searchParams.set("client_secret", APP_SECRET);
    shortUrl.searchParams.set("redirect_uri", REDIRECT_URI);
    shortUrl.searchParams.set("code", code);
    const shortRes = await fetch(shortUrl.toString());
    const shortData = await shortRes.json();
    if (!shortRes.ok || !shortData.access_token) {
      console.error("Facebook token exchange failed:", shortData);
      return failRedirect("Facebook didn't return an access token");
    }

    // Exchanges the short-lived (~1-2h) token for a long-lived (~60 day) one
    // immediately — the short-lived token is never stored. Mirrors
    // Instagram's ig_exchange_token step.
    const longUrl = new URL(`https://graph.facebook.com/${FACEBOOK_VERSION}/oauth/access_token`);
    longUrl.searchParams.set("grant_type", "fb_exchange_token");
    longUrl.searchParams.set("client_id", APP_ID);
    longUrl.searchParams.set("client_secret", APP_SECRET);
    longUrl.searchParams.set("fb_exchange_token", shortData.access_token);
    const longRes = await fetch(longUrl.toString());
    const longData = await longRes.json();
    if (!longRes.ok || !longData.access_token) {
      console.error("Facebook long-lived token exchange failed:", longData);
      return failRedirect("Could not finish connecting Facebook");
    }
    const longLivedToken = longData.access_token;

    // Confirms who we just connected.
    const meUrl = new URL(`https://graph.facebook.com/${FACEBOOK_VERSION}/me`);
    meUrl.searchParams.set("fields", "id,name");
    meUrl.searchParams.set("access_token", longLivedToken);
    const meRes = await fetch(meUrl.toString());
    const me = await meRes.json();
    if (!meRes.ok || !me.id) {
      console.error("Facebook /me lookup failed:", me);
      return failRedirect("Could not confirm the connected Facebook account");
    }

    const now = Date.now();
    // Meta doesn't return expires_in on the fb_exchange_token step in all
    // cases — long-lived user tokens are documented as lasting ~60 days, so
    // that's used as a safe default when it's omitted.
    const expiresInSec = longData.expires_in || 60 * 24 * 60 * 60;

    const account = await prisma.facebookAccount.upsert({
      where: {
        // one row per (client, fb user) so reconnecting refreshes the token instead of duplicating
        clientId_fbUserId: { clientId, fbUserId: String(me.id) },
      },
      update: {
        fbUserName: me.name || null,
        accessTokenEnc: encrypt(longLivedToken),
        accessExpiresAt: new Date(now + expiresInSec * 1000),
      },
      create: {
        clientId,
        fbUserId: String(me.id),
        fbUserName: me.name || null,
        accessTokenEnc: encrypt(longLivedToken),
        accessExpiresAt: new Date(now + expiresInSec * 1000),
        connectedById: statePayload.adminId,
      },
    });

    // Syncs Pages immediately after connection without failing the
    // connection if Page access or a Graph API error occurs — the user can
    // always hit "Refresh Pages" afterward.
    try {
      await syncPagesForAccount(account.id, longLivedToken);
    } catch (syncErr) {
      console.warn(`Facebook page sync skipped for account ${account.id}:`, syncErr.message);
    }

    const url = new URL(`${FRONTEND_URL}${returnPath}`);
    url.searchParams.set("facebook_connected", account.id);
    return res.redirect(url.toString());
  } catch (err) {
    console.error(err);
    return failRedirect("Something went wrong connecting Facebook");
  }
});

// ─── Sync Pages for one connected account ──────────────────────────────────
// /me/accounts returns each Page's own (already long-lived, effectively
// non-expiring) access token directly — no separate per-page exchange step
// needed, unlike LinkedIn's org access token flow.
async function syncPagesForAccount(accountId, plainUserAccessToken) {
  const listUrl = new URL(`https://graph.facebook.com/${FACEBOOK_VERSION}/me/accounts`);
  listUrl.searchParams.set("fields", "id,name,category,access_token,picture{url}");
  listUrl.searchParams.set("access_token", plainUserAccessToken);

  const listRes = await fetch(listUrl.toString());
  const listData = await listRes.json();
  if (!listRes.ok) {
    console.error("Facebook /me/accounts failed:", listData);
    throw new Error("Failed to fetch Facebook Pages");
  }

  const elements = listData.data || [];
  const seenIds = [];

  for (const el of elements) {
    if (!el.id || !el.access_token) continue;
    seenIds.push(el.id);

    await prisma.facebookPage.upsert({
      where: { facebookAccountId_pageId: { facebookAccountId: accountId, pageId: el.id } },
      update: {
        pageName: el.name || el.id,
        category: el.category || null,
        pictureUrl: el.picture?.data?.url || null,
        pageAccessTokenEnc: encrypt(el.access_token),
        isActive: true,
      },
      create: {
        facebookAccountId: accountId,
        pageId: el.id,
        pageName: el.name || el.id,
        category: el.category || null,
        pictureUrl: el.picture?.data?.url || null,
        pageAccessTokenEnc: encrypt(el.access_token),
      },
    });
  }

  // Anything not in this sync's results anymore = access was revoked.
  await prisma.facebookPage.updateMany({
    where: { facebookAccountId: accountId, pageId: { notIn: seenIds } },
    data: { isActive: false },
  });
}

// GET /api/facebook/accounts?clientId=123 — list connected accounts + pages
router.get("/accounts", requireAuth, async (req, res) => {
  const clientId = parseIntId(req.query.clientId);
  if (!clientId) return res.status(400).json({ error: "clientId is required" });

  const allowed = await canAccessClient(prisma, req.user, clientId);
  if (!allowed) return res.status(403).json({ error: "You don't manage this client" });

  try {
    const accounts = await prisma.facebookAccount.findMany({
      where: { clientId },
      include: { pages: { where: { isActive: true }, orderBy: { pageName: "asc" } } },
      orderBy: { createdAt: "desc" },
    });

    res.json(accounts.map((a) => ({
      id: a.id,
      fbUserName: a.fbUserName,
      accessExpiresAt: a.accessExpiresAt,
      createdAt: a.createdAt,
      pages: a.pages.map((p) => ({
        id: p.id,
        pageId: p.pageId,
        pageName: p.pageName,
        category: p.category,
        pictureUrl: p.pictureUrl,
      })),
    })));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// POST /api/facebook/accounts/:id/sync-pages — manual "Refresh Pages" button
router.post("/accounts/:id/sync-pages", requireAuth, requireAdmin, async (req, res) => {
  const id = parseIntId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid account id" });

  try {
    const account = await prisma.facebookAccount.findUnique({ where: { id } });
    if (!account) return res.status(404).json({ error: "Facebook account not found" });

    const allowed = await canAccessClient(prisma, req.user, account.clientId);
    if (!allowed) return res.status(403).json({ error: "You don't manage this client" });

    const accessToken = decrypt(account.accessTokenEnc);
    await syncPagesForAccount(account.id, accessToken);

    const pages = await prisma.facebookPage.findMany({ where: { facebookAccountId: id, isActive: true } });
    res.json({ success: true, pages });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to sync pages — the connection may need to be reconnected" });
  }
});

// DELETE /api/facebook/accounts/:id — disconnect
router.delete("/accounts/:id", requireAuth, requireAdmin, async (req, res) => {
  const id = parseIntId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid account id" });

  try {
    const account = await prisma.facebookAccount.findUnique({ where: { id } });
    if (!account) return res.status(404).json({ error: "Facebook account not found" });

    const allowed = await canAccessClient(prisma, req.user, account.clientId);
    if (!allowed) return res.status(403).json({ error: "You don't manage this client" });

    await prisma.facebookAccount.delete({ where: { id } }); // cascades to pages
    res.json({ success: true });
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Facebook account not found" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── Publish: manual "Post on Facebook" button ─────────────────────────────
router.post("/promotions/:id/publish", requireAuth, requireAdmin, async (req, res) => {
  const promotionId = parseIntId(req.params.id);
  if (!promotionId) return res.status(400).json({ error: "Invalid promotion id" });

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
        message: "A Facebook publish is already in progress for this promotion.",
      });
    }
    inFlightPublishes.add(promotionId);

    try {
      const result = await publishPromotionToFacebook(promotionId);
      res.json({ success: true, postId: result.postId, permalink: result.permalink });
    } finally {
      inFlightPublishes.delete(promotionId);
    }
  } catch (err) {
    // Only a normalized, safe code + human message ever reaches the frontend.
    console.error(`[facebook-publish] FAILED promotion ${promotionId}:`, err);
    const code = err instanceof FacebookPublishError ? err.code : "GENERIC_FACEBOOK_ERROR";
    const message = err.message || "Failed to post to Facebook";
    res.status(400).json({ error: code, message });
  }
});

module.exports = router;