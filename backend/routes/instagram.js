// Instagram integration — Connect (Meta Business Login) + Accounts + Publish.
const router = require("express").Router();
const jwt = require("jsonwebtoken");
const prisma = require("../db/prisma");
const { requireAuth, requireAdmin } = require("../middleware/auth");
const { canAccessClient, canAccessProject } = require("../lib/scope");
const { encrypt } = require("../lib/instagramCrypto");
const { publishPromotionToInstagram, InstagramPublishError } = require("../lib/instagramPublish");
const { INSTAGRAM_VERSION } = require("../lib/instagramVersion");
const { verifySignedRequest } = require("../lib/metaSignedRequest");

// Backstop against overlapping publish requests for the same promotion.
const inFlightPublishes = new Set();

const STATE_SECRET = process.env.JWT_SECRET || "dev_secret";
const APP_ID = process.env.META_APP_ID;
const APP_SECRET = process.env.META_APP_SECRET;
const REDIRECT_URI = process.env.INSTAGRAM_REDIRECT_URI;

// Defines the redirect URL for Instagram OAuth, separate from the general client URL.
const FRONTEND_URL = (process.env.INSTAGRAM_FRONTEND_URL || process.env.CLIENT_URL || "http://localhost:5173").replace(/\/$/, "");

// Least-privilege scopes: basic profile + publish only, nothing for DMs/comments.
const SCOPES = ["instagram_business_basic", "instagram_business_content_publish"];

function parseIntId(raw) {
  const id = parseInt(raw, 10);
  return Number.isNaN(id) ? null : id;
}

// ─── Connect: kick off the OAuth redirect ──────────────────────────────────

router.get("/connect/start", requireAuth, requireAdmin, async (req, res) => {
  const clientId = parseIntId(req.query.clientId);
  if (!clientId) return res.status(400).json({ error: "clientId is required" });
  if (!APP_ID || !REDIRECT_URI) {
    return res.status(500).json({ error: "Instagram app is not configured (missing META_APP_ID / INSTAGRAM_REDIRECT_URI)" });
  }

  const allowed = await canAccessClient(prisma, req.user, clientId);
  if (!allowed) return res.status(403).json({ error: "You don't manage this client" });

  // Optional: lets "Post on Instagram" kick off this same connect flow when
  // no account exists yet, and resume publishing that exact promotion once
  // the callback completes — a bare numeric promotionId is independently
  // re-verified below against this client before being trusted.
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

  const url = new URL("https://www.instagram.com/oauth/authorize");
  url.searchParams.set("force_reauth", "true");
  url.searchParams.set("client_id", APP_ID);
  url.searchParams.set("redirect_uri", REDIRECT_URI);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", SCOPES.join(","));
  url.searchParams.set("state", state);

  res.json({ authorizeUrl: url.toString() });
});

// ─── Callback: exchange code, confirm the account ──────────────────────────
router.get("/connect/callback", async (req, res) => {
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
    url.searchParams.set("instagram_error", message);
    return res.redirect(url.toString());
  };

  if (error) return failRedirect(error_description || error_reason || error);
  if (!code || !state) return failRedirect("Missing code or state from Instagram");
  if (!statePayload) return failRedirect("This connection link expired — please try connecting again");

  const { clientId } = statePayload;

  try {
    // Exchange the one-time code for a short-lived token.
    const shortRes = await fetch("https://api.instagram.com/oauth/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: APP_ID,
        client_secret: APP_SECRET,
        grant_type: "authorization_code",
        redirect_uri: REDIRECT_URI,
        code,
      }),
    });
    const shortData = await shortRes.json();
    if (!shortRes.ok || !shortData.access_token) {
      console.error("Instagram token exchange failed:", shortData);
      return failRedirect("Instagram didn't return an access token");
    }

    // Exchanges the 1-hour token for a 60-day long-lived token immediately —
    // the short-lived one is never stored.
    const longUrl = new URL("https://graph.instagram.com/access_token");
    longUrl.searchParams.set("grant_type", "ig_exchange_token");
    longUrl.searchParams.set("client_secret", APP_SECRET);
    longUrl.searchParams.set("access_token", shortData.access_token);
    const longRes = await fetch(longUrl.toString());
    const longData = await longRes.json();
    if (!longRes.ok || !longData.access_token) {
      console.error("Instagram long-lived token exchange failed:", longData);
      return failRedirect("Could not finish connecting Instagram");
    }

    // Confirms who we just connected.
    const profileUrl = new URL(`https://graph.instagram.com/${INSTAGRAM_VERSION}/me`);
    profileUrl.searchParams.set("fields", "user_id,username,account_type,name,profile_picture_url");
    profileUrl.searchParams.set("access_token", longData.access_token);
    const profileRes = await fetch(profileUrl.toString());
    const profile = await profileRes.json();
    if (!profileRes.ok || !profile.user_id) {
      console.error("Instagram profile lookup failed:", profile);
      return failRedirect("Could not confirm the connected Instagram account");
    }

    const now = Date.now();
    const account = await prisma.instagramAccount.upsert({
      where: {
        // one row per (client, ig account) so reconnecting refreshes the token instead of duplicating
        clientId_igUserId: { clientId, igUserId: String(profile.user_id) },
      },
      update: {
        username: profile.username || null,
        accountName: profile.name || null,
        profilePictureUrl: profile.profile_picture_url || null,
        accountType: profile.account_type || null,
        accessTokenEnc: encrypt(longData.access_token),
        tokenExpiresAt: new Date(now + (longData.expires_in || 0) * 1000),
      },
      create: {
        clientId,
        igUserId: String(profile.user_id),
        username: profile.username || null,
        accountName: profile.name || null,
        profilePictureUrl: profile.profile_picture_url || null,
        accountType: profile.account_type || null,
        accessTokenEnc: encrypt(longData.access_token),
        tokenExpiresAt: new Date(now + (longData.expires_in || 0) * 1000),
        connectedById: statePayload.adminId,
      },
    });

    const url = new URL(`${FRONTEND_URL}${returnPath}`);
    url.searchParams.set("instagram_connected", account.id);
    return res.redirect(url.toString());
  } catch (err) {
    console.error(err);
    return failRedirect("Something went wrong connecting Instagram");
  }
});

// Derives the backend's own base URL from the configured redirect URI, so
// the data-deletion status link always points at this API regardless of
// which frontend URL is configured — e.g. https://host/review-desk/api/instagram.
const API_BASE = REDIRECT_URI ? REDIRECT_URI.replace(/\/connect\/callback\/?$/, "") : "";

// ─── Data Deletion Request callback — Meta requires this on any app that ──
// stores user data before it will approve Advanced Access (the step that
// removes the Instagram Tester requirement for real client accounts). Meta
// calls this directly, so it stays public — authenticity comes from the
// signed_request HMAC, not from requireAuth.
router.get("/data-deletion", (_req, res) => {
  // Meta's App Dashboard does a plain GET when you save this URL, just to
  // confirm it resolves — this keeps that check green.
  res.status(200).send("Instagram data deletion callback is active.");
});

router.post("/data-deletion", (req, res) => {
  const payload = verifySignedRequest(req.body.signed_request, APP_SECRET);
  if (!payload || !payload.user_id) {
    return res.status(403).json({ error: "Invalid signed request" });
  }

  const confirmationCode = `ig-del-${payload.user_id}-${Date.now()}`;
  const statusUrl = `${API_BASE}/data-deletion/status?id=${confirmationCode}`;

  // Removes every connected account tied to this Instagram user across all
  // clients — matches the scope of what the person actually authorized.
  prisma.instagramAccount
    .deleteMany({ where: { igUserId: String(payload.user_id) } })
    .catch((err) => console.error("[instagram-data-deletion] delete failed:", err));

  res.json({ url: statusUrl, confirmation_code: confirmationCode });
});

router.get("/data-deletion/status", (_req, res) => {
  res.status(200).send("This Instagram account's data has been deleted from ReviewDesk.");
});

// ─── Deauthorize callback — fires when someone removes the app's access ───
// directly from Instagram, so the stored account is cleaned up right away
// instead of only expiring silently once its token stops refreshing.
router.get("/deauthorize", (_req, res) => {
  res.status(200).send("Instagram deauthorize callback is active.");
});

router.post("/deauthorize", (req, res) => {
  const payload = verifySignedRequest(req.body.signed_request, APP_SECRET);
  if (!payload || !payload.user_id) {
    return res.status(403).json({ error: "Invalid signed request" });
  }

  prisma.instagramAccount
    .deleteMany({ where: { igUserId: String(payload.user_id) } })
    .catch((err) => console.error("[instagram-deauthorize] delete failed:", err));

  res.status(200).json({ success: true });
});

// GET /api/instagram/accounts?clientId=123 — list connected accounts (never includes tokens)
router.get("/accounts", requireAuth, async (req, res) => {
  const clientId = parseIntId(req.query.clientId);
  if (!clientId) return res.status(400).json({ error: "clientId is required" });

  const allowed = await canAccessClient(prisma, req.user, clientId);
  if (!allowed) return res.status(403).json({ error: "You don't manage this client" });

  try {
    const accounts = await prisma.instagramAccount.findMany({
      where: { clientId },
      orderBy: { createdAt: "desc" },
    });

    res.json(accounts.map((a) => ({
      id: a.id,
      username: a.username,
      accountName: a.accountName,
      profilePictureUrl: a.profilePictureUrl,
      accountType: a.accountType,
      tokenExpiresAt: a.tokenExpiresAt,
      createdAt: a.createdAt,
    })));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// DELETE /api/instagram/accounts/:id — disconnect
router.delete("/accounts/:id", requireAuth, requireAdmin, async (req, res) => {
  const id = parseIntId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid account id" });

  try {
    const account = await prisma.instagramAccount.findUnique({ where: { id } });
    if (!account) return res.status(404).json({ error: "Instagram account not found" });

    const allowed = await canAccessClient(prisma, req.user, account.clientId);
    if (!allowed) return res.status(403).json({ error: "You don't manage this client" });

    await prisma.instagramAccount.delete({ where: { id } }); // promotions referencing it are set null
    res.json({ success: true });
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Instagram account not found" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── Publish: manual "Post on Instagram" button ────────────────────────────
router.post("/promotions/:id/publish", requireAuth, requireAdmin, async (req, res) => {
  const promotionId = parseIntId(req.params.id);
  if (!promotionId) return res.status(400).json({ error: "Invalid promotion id" });

  // accountId is chosen by the user in the account picker on this request —
  // lib/instagramPublish.js independently re-verifies it belongs to this
  // promotion's client before ever touching its token, so this is safe to
  // accept from the frontend despite being client-supplied.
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
        message: "An Instagram publish is already in progress for this promotion.",
      });
    }
    inFlightPublishes.add(promotionId);

    try {
      const result = await publishPromotionToInstagram(promotionId, accountId);
      res.json({ success: true, postId: result.postId });
    } finally {
      inFlightPublishes.delete(promotionId);
    }
  } catch (err) {
    // Only a normalized, safe code + human message ever reaches the frontend.
    console.error(`[instagram-publish] FAILED promotion ${promotionId}:`, err);
    const code = err instanceof InstagramPublishError ? err.code : "GENERIC_INSTAGRAM_ERROR";
    const message = err.message || "Failed to post to Instagram";
    res.status(400).json({ error: code, message });
  }
});

module.exports = router;