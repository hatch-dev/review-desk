// LinkedIn integration — Connect (OAuth) + Company Page sync + Publish.
const router = require("express").Router();
const jwt = require("jsonwebtoken");
const prisma = require("../db/prisma");
const { requireAuth, requireAdmin } = require("../middleware/auth");
const { canAccessClient, canAccessProject } = require("../lib/scope");
const { encrypt, decrypt } = require("../lib/linkedinCrypto");
const { publishPromotionToLinkedIn, LinkedInPublishError } = require("../lib/linkedinPublish");

// Backstop against overlapping publish requests for the same promotion.
const inFlightPublishes = new Set();
const { LINKEDIN_VERSION } = require("../lib/linkedinVersion");

const STATE_SECRET = process.env.JWT_SECRET || "dev_secret";
const CLIENT_ID = process.env.LINKEDIN_CLIENT_ID;
const CLIENT_SECRET = process.env.LINKEDIN_CLIENT_SECRET;
const REDIRECT_URI = process.env.LINKEDIN_REDIRECT_URI;

// Defines the redirect URL for LinkedIn OAuth, separate from the general client URL.
const FRONTEND_URL = (process.env.LINKEDIN_FRONTEND_URL || process.env.CLIENT_URL || "http://localhost:5173").replace(/\/$/, "");

// Defines the active LinkedIn API version and requests only approved OAuth scopes.
const SCOPES = ["openid", "profile", "w_member_social"];
// const SCOPES = ["openid", "profile", "w_member_social", "r_organization_admin", "w_organization_social"];

function parseIntId(raw) {
  const id = parseInt(raw, 10);
  return Number.isNaN(id) ? null : id;
}

function restliHeaders(accessToken) {
  return {
    Authorization: `Bearer ${accessToken}`,
    "LinkedIn-Version": LINKEDIN_VERSION,
    "X-Restli-Protocol-Version": "2.0.0",
  };
}

// ─── Step 3 — Connect: kick off the OAuth redirect ─────────────────────────

router.get("/connect/start", requireAuth, requireAdmin, async (req, res) => {
  const clientId = parseIntId(req.query.clientId);
  if (!clientId) return res.status(400).json({ error: "clientId is required" });
  if (!CLIENT_ID || !REDIRECT_URI) {
    return res.status(500).json({ error: "LinkedIn app is not configured (missing LINKEDIN_CLIENT_ID / LINKEDIN_REDIRECT_URI)" });
  }

  const allowed = await canAccessClient(prisma, req.user, clientId);
  if (!allowed) return res.status(403).json({ error: "You don't manage this client" });

  // Optional: lets "Post on LinkedIn" kick off this same connect flow when no
  // account exists yet, and resume publishing that exact promotion once the
  // callback completes. Only a bare numeric promotionId is ever accepted —
  // never a URL — and it's independently verified below to actually belong
  // to this client and to be accessible by this admin before being trusted,
  // so a forged id can't be used to steer the OAuth return elsewhere.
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

  const url = new URL("https://www.linkedin.com/oauth/v2/authorization");
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", CLIENT_ID);
  url.searchParams.set("redirect_uri", REDIRECT_URI);
  url.searchParams.set("state", state);
  url.searchParams.set("scope", SCOPES.join(" "));

  res.json({ authorizeUrl: url.toString() });
});

// ─── Step 3/4 — Callback: exchange code, confirm the account ───────────────
router.get("/connect/callback", async (req, res) => {
  // TEMPORARY DEBUG LOGGING — remove once the "Missing code or state" issue
  // is confirmed fixed. Never logs client_secret / access_token / refresh_token.
  console.log("[linkedin-callback] originalUrl:", req.originalUrl);
  console.log("[linkedin-callback] query:", req.query);
  console.log("[linkedin-callback] code:", req.query.code ? "CODE_PRESENT" : "NO_CODE");
  console.log("[linkedin-callback] state:", req.query.state ? "STATE_PRESENT" : "NO_STATE");

  const { code, state, error, error_description } = req.query;

  // Try to resolve the signed state up front — LinkedIn echoes `state` back
  // even when the user cancels/denies, so this lets both the success path
  // and failure paths (Test C) return to the exact promotion that started
  // the connection, instead of always landing on the generic Clients page.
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
    url.searchParams.set("linkedin_error", message);
    return res.redirect(url.toString());
  };

  if (error) return failRedirect(error_description || error);
  if (!code || !state) return failRedirect("Missing code or state from LinkedIn");
  if (!statePayload) return failRedirect("This connection link expired — please try connecting again");

  const { clientId } = statePayload;

  try {
    // Exchange the one-time code for tokens.
    const tokenRes = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: REDIRECT_URI,
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
      }),
    });
    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.access_token) {
      console.error("LinkedIn token exchange failed:", tokenData);
      return failRedirect("LinkedIn didn't return an access token");
    }

    const { access_token, refresh_token, expires_in, refresh_token_expires_in } = tokenData;

    // Confirm who we just connected (Step 4).
    const profileRes = await fetch("https://api.linkedin.com/v2/userinfo", {
      headers: { Authorization: `Bearer ${access_token}` },
    });
    const profile = await profileRes.json();
    if (!profileRes.ok || !profile.sub) {
      console.error("LinkedIn userinfo failed:", profile);
      return failRedirect("Could not confirm the connected LinkedIn account");
    }

    const now = Date.now();
    const account = await prisma.linkedInAccount.upsert({
      where: {
        // one row per (client, member) so reconnecting refreshes tokens instead of duplicating
        clientId_memberUrn: { clientId, memberUrn: profile.sub },
      },
      update: {
        memberName: profile.name || null,
        accessTokenEnc: encrypt(access_token),
        refreshTokenEnc: refresh_token ? encrypt(refresh_token) : null,
        accessExpiresAt: new Date(now + (expires_in || 0) * 1000),
        refreshExpiresAt: refresh_token_expires_in ? new Date(now + refresh_token_expires_in * 1000) : null,
      },
      create: {
        clientId,
        memberUrn: profile.sub,
        memberName: profile.name || null,
        accessTokenEnc: encrypt(access_token),
        refreshTokenEnc: refresh_token ? encrypt(refresh_token) : null,
        accessExpiresAt: new Date(now + (expires_in || 0) * 1000),
        refreshExpiresAt: refresh_token_expires_in ? new Date(now + refresh_token_expires_in * 1000) : null,
        connectedById: statePayload.adminId,
      },
    });

    // Syncs Company Pages immediately after connection without failing the connection if page access or LinkedIn errors occur.
    try {
      await syncPagesForAccount(account.id, access_token);
    } catch (syncErr) {
      console.warn(`LinkedIn page sync skipped for account ${account.id}:`, syncErr.message);
    }

    const url = new URL(`${FRONTEND_URL}${returnPath}`);
    url.searchParams.set("linkedin_connected", account.id);
    return res.redirect(url.toString());
  } catch (err) {
    console.error(err);
    return failRedirect("Something went wrong connecting LinkedIn");
  }
});

// ─── Step 5 — Sync Company Pages for one connected account ─────────────────
async function syncPagesForAccount(accountId, plainAccessToken) {
  const listRes = await fetch(
    "https://api.linkedin.com/v2/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED",
    { headers: restliHeaders(plainAccessToken) }
  );
  const listData = await listRes.json();
  if (!listRes.ok) {
    console.error("LinkedIn organizationAcls failed:", listData);
    throw new Error("Failed to fetch LinkedIn pages");
  }

  const elements = listData.elements || [];
  const seenUrns = [];

  for (const el of elements) {
    const orgUrn = el["organization"] || el["organizationTarget"];
    if (!orgUrn) continue;
    seenUrns.push(orgUrn);

    // Fetches the page name and logo without failing the sync if the lookup fails.
    let pageName = orgUrn;
    let logoUrl = null;
    try {
      const orgId = orgUrn.split(":").pop();
      const orgRes = await fetch(`https://api.linkedin.com/rest/organizations/${orgId}`, {
        headers: restliHeaders(plainAccessToken),
      });
      const orgData = await orgRes.json();
      if (orgRes.ok) {
        pageName = orgData.localizedName || pageName;
        logoUrl = orgData.logoV2?.original || null;
      }
    } catch {
      // keep fallback name/logo
    }

    await prisma.linkedInPage.upsert({
      where: { linkedInAccountId_organizationUrn: { linkedInAccountId: accountId, organizationUrn: orgUrn } },
      update: { pageName, logoUrl, role: el.role || "ADMINISTRATOR", isActive: true },
      create: { linkedInAccountId: accountId, organizationUrn: orgUrn, pageName, logoUrl, role: el.role || "ADMINISTRATOR" },
    });
  }

  // Anything not in this sync's results anymore = access was revoked.
  await prisma.linkedInPage.updateMany({
    where: { linkedInAccountId: accountId, organizationUrn: { notIn: seenUrns } },
    data: { isActive: false },
  });
}

// GET /api/linkedin/accounts?clientId=123 — list connected accounts + pages
router.get("/accounts", requireAuth, async (req, res) => {
  const clientId = parseIntId(req.query.clientId);
  if (!clientId) return res.status(400).json({ error: "clientId is required" });

  const allowed = await canAccessClient(prisma, req.user, clientId);
  if (!allowed) return res.status(403).json({ error: "You don't manage this client" });

  try {
    const accounts = await prisma.linkedInAccount.findMany({
      where: { clientId },
      include: { pages: { where: { isActive: true }, orderBy: { pageName: "asc" } } },
      orderBy: { createdAt: "desc" },
    });

    res.json(accounts.map((a) => ({
      id: a.id,
      memberName: a.memberName,
      accessExpiresAt: a.accessExpiresAt,
      createdAt: a.createdAt,
      pages: a.pages.map((p) => ({
        id: p.id,
        organizationUrn: p.organizationUrn,
        pageName: p.pageName,
        logoUrl: p.logoUrl,
        role: p.role,
      })),
    })));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// POST /api/linkedin/accounts/:id/sync-pages — manual "Refresh Pages" button
router.post("/accounts/:id/sync-pages", requireAuth, requireAdmin, async (req, res) => {
  const id = parseIntId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid account id" });

  try {
    const account = await prisma.linkedInAccount.findUnique({ where: { id } });
    if (!account) return res.status(404).json({ error: "LinkedIn account not found" });

    const allowed = await canAccessClient(prisma, req.user, account.clientId);
    if (!allowed) return res.status(403).json({ error: "You don't manage this client" });

    const accessToken = decrypt(account.accessTokenEnc);
    await syncPagesForAccount(account.id, accessToken);

    const pages = await prisma.linkedInPage.findMany({ where: { linkedInAccountId: id, isActive: true } });
    res.json({ success: true, pages });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to sync pages — the connection may need to be reconnected" });
  }
});

// DELETE /api/linkedin/accounts/:id — disconnect
router.delete("/accounts/:id", requireAuth, requireAdmin, async (req, res) => {
  const id = parseIntId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid account id" });

  try {
    const account = await prisma.linkedInAccount.findUnique({ where: { id } });
    if (!account) return res.status(404).json({ error: "LinkedIn account not found" });

    const allowed = await canAccessClient(prisma, req.user, account.clientId);
    if (!allowed) return res.status(403).json({ error: "You don't manage this client" });

    await prisma.linkedInAccount.delete({ where: { id } }); // cascades to pages
    res.json({ success: true });
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "LinkedIn account not found" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── Step 7 — Publish: manual "Post on LinkedIn" button ────────────────────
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
        message: "A LinkedIn publish is already in progress for this promotion.",
      });
    }
    inFlightPublishes.add(promotionId);

    try {
      const result = await publishPromotionToLinkedIn(promotionId);
      // TEMP diagnostic log — remove once posting is confirmed working.
      console.log(`[linkedin-publish] SUCCESS promotion ${promotionId}: postUrn=${result.postUrn}`);
      res.json({ success: true, postUrn: result.postUrn });
    } finally {
      inFlightPublishes.delete(promotionId);
    }
  } catch (err) {
    // Only a normalized, safe code + human message ever reaches the frontend.
    console.error(`[linkedin-publish] FAILED promotion ${promotionId}:`, err);
    const code = err instanceof LinkedInPublishError ? err.code : "GENERIC_LINKEDIN_ERROR";
    const message = err.message || "Failed to post to LinkedIn";
    res.status(400).json({ error: code, message });
  }
});

module.exports = router;