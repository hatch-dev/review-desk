// Google Search Console for SEO projects.
//
// ONE-TIME OFFICE ACCOUNT MODEL
// ─────────────────────────────
// The SEO team uses ONE office Google account that has access to many
// clients' Search Console properties. That account is authorized ONCE and
// saved in seo_google_accounts (encrypted refresh token). Every SEO project
// then reuses it — nobody sees the Google login screen again unless the
// token is revoked/expired or they explicitly choose "Change Google account".
//
//   seo_google_accounts            → the single saved office Google login (tokens)
//   seo_search_console_connections → per project: ONLY the selected property
//                                    (siteUrl) + clientId. No tokens.
//
// Registered onto the SEO router (routes/seo.js), so every route below already
// runs behind requireAuth + requireFullAdmin, and every route re-checks the
// SEO client/project scope through getSeoScopedProject().
//
// OAuth flow (only for first connect / reconnect / change account):
//   1. GET  /api/seo/search-console/connect/start    → Google authorize URL
//      (refused with alreadyConnected:true while a valid account is saved,
//       unless mode=reconnect|change is sent explicitly)
//   2. GET  /api/search-console/callback              (Google redirect, not
//      authenticated) → verifies signed state, exchanges the code, parks the
//      encrypted tokens in a short-lived single-use grant.
//   3. POST /api/seo/search-console/connect/finalize (authenticated) → the
//      same user redeems the grant; tokens are saved as the office account.
//
// Everyday flow:
//   POST /api/seo/search-console/run → reuse saved account → access token
//   (refreshed silently when needed) → project's property → performance data.
//   The property is resolved AUTOMATICALLY from the project's website URL:
//   only properties that cover that website are considered (Domain property
//   for the site → exact URL-prefix → www/http variant → broader property with
//   a page filter limiting data to the project's own URLs). Unrelated
//   properties of other clients are never listed, selectable or queried.
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const gsc = require("./googleSearchConsole");
const googleCrypto = require("./googleCrypto");
const { GSC_ERRORS } = require("./seoSearchConsoleErrors");

const STATE_TTL = "10m";
const GRANT_TTL_MS = 10 * 60 * 1000;
const REFRESH_SKEW_MS = 60 * 1000;
const STATE_PURPOSE = "gsc_oauth";
// One-time server-side setup (scripts/connectSearchConsole.js). Only someone
// with shell access to the server can create this signed state.
const SETUP_PURPOSE = "gsc_setup";
const SETUP_STATE_TTL = "30m";
// Website authorization: the website OWNER (or anyone with verified Search
// Console access to that site) approves Review Desk with their own Google
// account. The saved authorization is scoped to ONE client and is only used
// for that client's SEO projects.
const SITE_PURPOSE = "gsc_site";          // Google OAuth state (short-lived)
const INVITE_PURPOSE = "gsc_site_invite"; // shareable authorization link
const INVITE_TTL_SECONDS = 7 * 24 * 60 * 60;
const SITE_STATE_TTL = "30m";
const AUTHORIZE_WEBSITE_ROUTE = "/authorize-website";
const CONNECT_MODES = new Set(["connect", "reconnect", "change"]);

const STATUS = Object.freeze({
  CONNECTED: "connected",
  NEEDS_RECONNECT: "needs_reconnect",
  INSUFFICIENT_SCOPE: "insufficient_scope",
});

const POSITION_NOTE =
  "Average position reported by Google Search Console for the selected range and filters. "
  + "It is not the live Google SERP rank tracked in the Keywords module.";

function stateSecret() {
  return process.env.JWT_SECRET || "dev_secret";
}

function frontendUrl() {
  return (process.env.GOOGLE_FRONTEND_URL || process.env.CLIENT_URL || "http://localhost:5173").replace(/\/$/, "");
}

function toInt(value) {
  const n = typeof value === "number" ? value : parseInt(value, 10);
  return Number.isInteger(n) && n > 0 && String(n) === String(value).trim() ? n : null;
}

function httpError(status, message, code, extra) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  if (extra) err.extra = extra;
  return err;
}

function hashGrant(raw) {
  return crypto.createHash("sha256").update(String(raw)).digest("hex");
}

function configState() {
  const missing = gsc.missingConfig();
  if (!googleCrypto.isConfigured()) missing.push("GOOGLE_TOKEN_ENC_KEY");
  return { configured: missing.length === 0, missing };
}

function requireConfigured() {
  const { configured, missing } = configState();
  if (!configured) {
    throw httpError(503, `Google Search Console is not configured on the server (missing: ${missing.join(", ")}).`, GSC_ERRORS.NOT_CONFIGURED);
  }
}

function projectInfo(project) {
  return {
    id: project.id,
    name: project.name,
    websiteUrl: project.websiteUrl,
    clientId: project.clientId,
  };
}

// The only shape of a connection that ever leaves the server. No token,
// no encrypted token, no Google account id.
//   account → the shared office Google login (same for every project)
//   link    → this project's own property selection
function mapStatus(project, account, link, extras = {}) {
  const cfg = configState();
  const property = link && link.propertyUrl
    ? {
      siteUrl: link.propertyUrl,
      clientId: link.clientId,
      seoProjectId: link.seoProjectId,
      type: link.propertyType || gsc.propertyType(link.propertyUrl),
      permissionLevel: link.propertyPermissionLevel || null,
      selectedAt: link.propertySelectedAt || null,
      matchesProject: gsc.propertyMatchesWebsite(link.propertyUrl, project.websiteUrl),
      scopedToWebsite: !!(gsc.propertyCoverage(link.propertyUrl, project.websiteUrl) || {}).pageFilter,
      accountEmail: link.googleAccountEmail || null,
      viaWebsiteAuthorization: !!extras.linkAccount && extras.linkAccount.clientId != null,
    }
    : null;
  return {
    project: projectInfo(project),
    configured: cfg.configured,
    missingConfig: cfg.missing,
    connected: !!account && account.connectionStatus === STATUS.CONNECTED,
    status: account ? account.connectionStatus : "not_connected",
    account: account ? { email: account.googleAccountEmail || null, shared: true } : null,
    property,
    connectedAt: account ? account.createdAt : null,
    updatedAt: account ? account.updatedAt : null,
    lastError: (account && account.lastError) || (link && link.lastError) || null,
    // Client-scoped website authorizations (never tokens).
    websiteAuthorizations: (extras.websiteAccounts || []).map((a) => ({
      id: a.id,
      email: a.googleAccountEmail || null,
      status: a.connectionStatus,
      connectedAt: a.createdAt,
    })),
  };
}

function sendError(res, err, label) {
  if (err && err.status) {
    const body = { error: err.message, code: err.code || null, ...(err.extra || {}) };
    if (err.retryAfter) {
      body.retryAfter = err.retryAfter;
      res.set?.("Retry-After", String(err.retryAfter));
    }
    return res.status(err.status).json(body);
  }
  console.error(`[seo-search-console] ${label}:`, err && err.message ? err.message : err);
  return res.status(500).json({ error: "Server error", code: GSC_ERRORS.SERVER_ERROR });
}

// Saves THE office Google account (only one is kept). Same account again →
// tokens updated in place (refresh token kept if Google didn't send a new
// one). Different account → old one revoked (best effort) and replaced;
// project property selections are kept and re-validated on the next run.
// `data` already holds ENCRYPTED token values.
async function saveOfficeAccount(prisma, data) {
  const accounts = prisma.seoGoogleAccount;
  const existing = await accounts.findFirst({ where: { clientId: null }, orderBy: { updatedAt: "desc" } });
  const sameAccount = !!(existing && existing.googleAccountId && data.googleAccountId
    && existing.googleAccountId === data.googleAccountId);
  const refreshTokenEnc = data.refreshTokenEnc || (sameAccount ? existing.refreshTokenEnc : null);
  if (!refreshTokenEnc) {
    throw httpError(502, "Google did not return a long-lived authorization for this account. Remove the app's access at myaccount.google.com/permissions and authorize again.", GSC_ERRORS.OAUTH_FAILED);
  }
  const row = {
    googleAccountId: data.googleAccountId || null,
    googleAccountEmail: data.googleAccountEmail || null,
    accessTokenEnc: data.accessTokenEnc || null,
    refreshTokenEnc,
    accessExpiresAt: data.accessExpiresAt || null,
    grantedScopes: data.grantedScopes || null,
    connectionStatus: STATUS.CONNECTED,
    lastError: null,
    connectedById: data.connectedById || null,
  };
  if (sameAccount) {
    const account = await accounts.update({ where: { id: existing.id }, data: row });
    await accounts.deleteMany({ where: { clientId: null, id: { not: account.id } } });
    return account;
  }
  const old = await accounts.findMany({ where: { clientId: null } });
  for (const r of old) {
    let oldToken = null;
    try { oldToken = googleCrypto.decrypt(r.refreshTokenEnc); } catch { oldToken = null; }
    if (oldToken) gsc.revokeToken(oldToken).catch(() => {});
  }
  await accounts.deleteMany({ where: { clientId: null } });
  return accounts.create({ data: row });
}

// Saves a website authorization for ONE client. Re-authorizing the same
// Google account updates it in place; other accounts of the client are kept.
async function saveWebsiteAccount(prisma, clientId, data) {
  const accounts = prisma.seoGoogleAccount;
  const existing = data.googleAccountId
    ? await accounts.findFirst({ where: { clientId, googleAccountId: data.googleAccountId } })
    : null;
  const refreshTokenEnc = data.refreshTokenEnc || (existing ? existing.refreshTokenEnc : null);
  if (!refreshTokenEnc) {
    throw httpError(502, "Google did not return a long-lived authorization for this account. Remove Review Desk at myaccount.google.com/permissions and authorize again.", GSC_ERRORS.OAUTH_FAILED);
  }
  const row = {
    clientId,
    googleAccountId: data.googleAccountId || null,
    googleAccountEmail: data.googleAccountEmail || null,
    accessTokenEnc: data.accessTokenEnc || null,
    refreshTokenEnc,
    accessExpiresAt: data.accessExpiresAt || null,
    grantedScopes: data.grantedScopes || null,
    connectionStatus: STATUS.CONNECTED,
    lastError: null,
    connectedById: data.connectedById || null,
  };
  if (existing) return accounts.update({ where: { id: existing.id }, data: row });
  return accounts.create({ data: row });
}

// Saves which property (and which saved Google authorization) THIS project uses.
async function upsertProjectLink(prisma, project, account, site, userId) {
  const data = {
    clientId: project.clientId,
    googleAccountRefId: account.id,
    googleAccountId: account.googleAccountId || null,
    googleAccountEmail: account.googleAccountEmail || null,
    propertyUrl: site.siteUrl,
    propertyType: site.type || gsc.propertyType(site.siteUrl),
    propertyPermissionLevel: site.permissionLevel || null,
    propertySelectedAt: new Date(),
    connectionStatus: STATUS.CONNECTED,
    lastError: null,
    connectedById: userId || null,
  };
  return prisma.seoSearchConsoleConnection.upsert({
    where: { seoProjectId: project.id },
    create: { seoProjectId: project.id, ...data },
    update: data,
  });
}

// Public URL of the shareable "Authorize website" entry point, derived from
// GOOGLE_REDIRECT_URI so ReviewDesk always stays on its own domain/prefix.
function authorizeWebsiteBaseUrl() {
  const redirect = String(process.env.GOOGLE_REDIRECT_URI || "");
  return redirect.replace(/\/callback\/?$/, AUTHORIZE_WEBSITE_ROUTE);
}

function buildWebsiteInvite(project, userId) {
  const token = jwt.sign(
    { purpose: INVITE_PURPOSE, seoProjectId: project.id, clientId: project.clientId, userId: userId || null },
    stateSecret(),
    { expiresIn: INVITE_TTL_SECONDS }
  );
  const url = new URL(authorizeWebsiteBaseUrl());
  url.searchParams.set("t", token);
  return { url: url.toString(), expiresAt: new Date(Date.now() + INVITE_TTL_SECONDS * 1000).toISOString() };
}

// Authorize URL for the one-time server-side setup. Used only by
// scripts/connectSearchConsole.js — never exposed through the API.
function buildSetupAuthorizeUrl() {
  const state = jwt.sign(
    { purpose: SETUP_PURPOSE, nonce: crypto.randomBytes(16).toString("hex") },
    stateSecret(),
    { expiresIn: SETUP_STATE_TTL }
  );
  return gsc.buildAuthorizeUrl(state, gsc.OFFICE_SCOPES);
}

module.exports = function registerSeoSearchConsoleRoutes(router, { prisma, getSeoScopedProject }) {
  const accounts = prisma.seoGoogleAccount;
  const links = prisma.seoSearchConsoleConnection;
  const grants = prisma.seoSearchConsoleOAuthGrant;

  async function resolveProject(req, source) {
    const seoProjectId = toInt(source.seoProjectId);
    if (!seoProjectId) throw httpError(400, "seoProjectId required", GSC_ERRORS.PROJECT_REQUIRED);
    const hasClient = source.clientId !== undefined && source.clientId !== "" && source.clientId !== null;
    if (!hasClient) throw httpError(400, "clientId required", GSC_ERRORS.PROJECT_REQUIRED);
    const clientId = toInt(source.clientId);
    if (clientId === null) throw httpError(404, "SEO project not found", GSC_ERRORS.PROJECT_NOT_FOUND);
    const project = await getSeoScopedProject(req.user, seoProjectId, clientId);
    if (!project) throw httpError(404, "SEO project not found", GSC_ERRORS.PROJECT_NOT_FOUND);
    return project;
  }

  // ── The shared office Google account ───────────────────────────────────
  async function getAccount() {
    return accounts.findFirst({ where: { clientId: null }, orderBy: { updatedAt: "desc" } });
  }

  // Website authorizations saved for this project's client only.
  async function getWebsiteAccounts(project) {
    return accounts.findMany({ where: { clientId: project.clientId }, orderBy: { createdAt: "asc" } });
  }

  // Every Google authorization that may be used for THIS project: the office
  // account first, then this client's website authorizations. Another
  // client's authorizations are never included.
  async function getCandidates(project) {
    const [office, website] = await Promise.all([getAccount(), getWebsiteAccounts(project)]);
    const usableWebsite = website.filter((a) => a.connectionStatus === STATUS.CONNECTED);
    if (office && office.connectionStatus === STATUS.CONNECTED) return [office, ...usableWebsite];
    if (usableWebsite.length) return usableWebsite;
    if (!office) {
      throw httpError(409, "Google Search Console is not authorized yet. Use \"Authorize website\" to connect this website with the owner's Google account, or have a developer run \"node scripts/connectSearchConsole.js\" once for the office account.", GSC_ERRORS.NOT_CONNECTED, { authorizeWebsite: true });
    }
    await requireAccount(); // throws the office account's precise problem
    return [];
  }

  async function markAccount(account, connectionStatus, lastError) {
    await accounts.update({
      where: { id: account.id },
      data: { connectionStatus, lastError: lastError ? String(lastError).slice(0, 500) : null },
    });
    account.connectionStatus = connectionStatus;
    account.lastError = lastError || null;
  }

  async function requireAccount() {
    const account = await getAccount();
    if (!account) {
      throw httpError(409, "Google Search Console is not authorized on the server yet. A developer needs to run \"node scripts/connectSearchConsole.js\" once on the ReviewDesk server.", GSC_ERRORS.NOT_CONNECTED);
    }
    if (account.connectionStatus === STATUS.NEEDS_RECONNECT) {
      throw httpError(409, "The saved Google authorization was revoked or has expired. A developer needs to run \"node scripts/connectSearchConsole.js\" once on the server to renew it.", GSC_ERRORS.RECONNECT_REQUIRED);
    }
    if (account.connectionStatus === STATUS.INSUFFICIENT_SCOPE) {
      throw httpError(403, "The saved Google account did not grant Search Console access. Please reconnect and allow Search Console access.", GSC_ERRORS.INSUFFICIENT_SCOPE);
    }
    return account;
  }

  // ── This project's property selection ─────────────────────────────────
  // Only ever used for the exact client + project it was saved for. If the
  // stored clientId doesn't match the project's current client it is treated
  // as "no property" — never served across clients.
  async function findLink(project) {
    const link = await links.findUnique({ where: { seoProjectId: project.id } });
    if (!link) return null;
    if (link.clientId !== project.clientId) return null;
    return link;
  }

  function safeDecrypt(value) {
    try {
      return googleCrypto.decrypt(value);
    } catch {
      return null; // key rotated / corrupted — treated as "reconnect required"
    }
  }

  // Returns a valid plaintext access token for the office account, silently
  // refreshing (and persisting) it from the saved refresh token when needed.
  async function getAccessToken(account, { force = false } = {}) {
    if (!force && account.accessTokenEnc && account.accessExpiresAt
      && new Date(account.accessExpiresAt).getTime() - REFRESH_SKEW_MS > Date.now()) {
      const token = safeDecrypt(account.accessTokenEnc);
      if (token) return token;
    }
    const refreshToken = account.refreshTokenEnc ? safeDecrypt(account.refreshTokenEnc) : null;
    if (!refreshToken) {
      await markAccount(account, STATUS.NEEDS_RECONNECT, "No usable saved refresh token");
      throw httpError(409, "The saved Google account authorization is no longer usable. Please reconnect the Google account.", GSC_ERRORS.RECONNECT_REQUIRED);
    }
    let refreshed;
    try {
      refreshed = await gsc.refreshAccessToken(refreshToken);
    } catch (err) {
      if (err.code === GSC_ERRORS.RECONNECT_REQUIRED) await markAccount(account, STATUS.NEEDS_RECONNECT, err.message);
      throw err;
    }
    const data = {
      accessTokenEnc: googleCrypto.encrypt(refreshed.accessToken),
      accessExpiresAt: refreshed.expiresAt,
      lastError: null,
    };
    if (refreshed.refreshToken) data.refreshTokenEnc = googleCrypto.encrypt(refreshed.refreshToken);
    if (refreshed.scope) data.grantedScopes = refreshed.scope;
    await accounts.update({ where: { id: account.id }, data });
    Object.assign(account, data);
    if (refreshed.scope && !gsc.hasSearchConsoleScope(refreshed.scope)) {
      await markAccount(account, STATUS.INSUFFICIENT_SCOPE, "Search Console scope missing from refreshed token");
      throw httpError(403, "The saved Google account did not grant Search Console access. Please reconnect.", GSC_ERRORS.INSUFFICIENT_SCOPE);
    }
    return refreshed.accessToken;
  }

  // Runs a Google call with a valid token. A 401 from Google (token revoked
  // early, clock skew) gets exactly one forced refresh + retry.
  async function withGoogle(account, fn) {
    let token = await getAccessToken(account);
    try {
      return await fn(token);
    } catch (err) {
      if (err.code === GSC_ERRORS.RECONNECT_REQUIRED && err.googleStatus === 401) {
        token = await getAccessToken(account, { force: true });
        try {
          return await fn(token);
        } catch (retryErr) {
          if (retryErr.code === GSC_ERRORS.RECONNECT_REQUIRED) await markAccount(account, STATUS.NEEDS_RECONNECT, retryErr.message);
          throw retryErr;
        }
      }
      if (err.code === GSC_ERRORS.INSUFFICIENT_SCOPE) await markAccount(account, STATUS.INSUFFICIENT_SCOPE, err.message);
      throw err;
    }
  }

  function noAccessMessage(account, siteUrl) {
    const who = account.googleAccountEmail || "The connected office Google account";
    return `${who} has no access to ${siteUrl} in Google Search Console. Ask the site owner to add this account as a user in Search Console, or choose another property.`;
  }

  function requireWebsite(project) {
    let ok = false;
    try {
      const raw = String(project.websiteUrl || "").trim();
      ok = !!raw && !!new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).hostname;
    } catch {
      ok = false;
    }
    if (!ok) {
      throw httpError(400, "This SEO project has no website URL. Edit the project and add its website URL, then run Search Console again.", GSC_ERRORS.WEBSITE_REQUIRED);
    }
  }

  function websiteHost(project) {
    try {
      const u = new URL(/^https?:\/\//i.test(project.websiteUrl) ? project.websiteUrl : `https://${project.websiteUrl}`);
      return u.hostname.replace(/^www\./, "");
    } catch {
      return project.websiteUrl;
    }
  }

  // Clear, actionable guidance when no usable property covers the website —
  // always paired with the "Authorize website" workflow in the UI.
  function noPropertyError(project, accountsTried, resolution) {
    const emails = accountsTried.map((a) => a.googleAccountEmail).filter(Boolean);
    const who = emails.length ? emails.join(", ") : "the connected Google account";
    const site = websiteHost(project);
    const extra = { authorizeWebsite: true, autoSetup: true, website: site, checkedAccounts: emails };
    if (resolution.unverified.length) {
      return httpError(403,
        `${who} is listed on the Search Console property for ${site} (${resolution.unverified[0].siteUrl}) but is not a verified user, so Google returns no data. `
        + `Authorize the website with the owner's Google account, or ask the owner to add the account as a Full or Restricted user in Search Console → Settings → Users and permissions.`,
        GSC_ERRORS.PROPERTY_ACCESS_DENIED, extra);
    }
    return httpError(404,
      `No Google Search Console property for ${site} is accessible to ${who}. `
      + `Authorize the website with the Google account that owns ${site} in Search Console, `
      + `or ask the owner to add ${emails[0] || "the office account"} in Search Console → Settings → Users and permissions (Restricted is enough).`,
      GSC_ERRORS.PROPERTY_NOT_FOUND, extra);
  }

  // Properties covering THIS project's website, across every usable Google
  // authorization for the project (office account preferred on ties).
  async function resolveForProject(project, candidates) {
    const related = [];
    const unverified = [];
    let firstError = null;
    for (const [index, account] of candidates.entries()) {
      let sites;
      try {
        sites = await withGoogle(account, (token) => gsc.listSites(token));
      } catch (err) {
        // One broken authorization must not block the others.
        if (!firstError) firstError = err;
        continue;
      }
      const r = gsc.resolvePropertyForWebsite(sites, project.websiteUrl);
      r.related.forEach((p) => related.push({ ...p, account, accountIndex: index }));
      r.unverified.forEach((p) => unverified.push({ ...p, account }));
    }
    related.sort((a, b) => (a.coverage.tier - b.coverage.tier) || (a.accountIndex - b.accountIndex)
      || a.siteUrl.localeCompare(b.siteUrl));
    if (!related.length && !unverified.length && firstError && candidates.length === 1) throw firstError;
    return { best: related[0] || null, related, unverified };
  }

  // Property list for "Change property": only this website's properties.
  async function buildProperties(project, candidates, link) {
    const resolution = await resolveForProject(project, candidates);
    const current = link ? link.propertyUrl : null;
    const seen = new Set();
    const properties = [];
    for (const p of resolution.related) {
      if (seen.has(p.siteUrl)) continue; // same property via two accounts → list once (best account)
      seen.add(p.siteUrl);
      properties.push({
        siteUrl: p.siteUrl,
        type: p.type,
        displayName: p.displayName,
        permissionLevel: p.permissionLevel,
        hasDataAccess: true,
        matchesProject: true,
        recommended: properties.length === 0,
        scopedToWebsite: !!p.coverage.pageFilter,
        accountEmail: p.account.googleAccountEmail || null,
        selected: p.siteUrl === current,
      });
    }
    const selected = properties.find((p) => p.selected) || null;
    return {
      project: projectInfo(project),
      account: candidates[0] ? { email: candidates[0].googleAccountEmail || null, shared: candidates[0].clientId == null } : null,
      properties,
      totalProperties: properties.length,
      accessibleProperties: properties.length,
      unverifiedProperties: resolution.unverified.map((p) => p.siteUrl),
      emptyReason: properties.length ? null : (resolution.unverified.length ? "no_verified_properties" : "no_properties"),
      authorizeWebsite: properties.length === 0,
      selectedSiteUrl: current || null,
      selectedPropertyAccessible: current ? !!selected : null,
      suggestedSiteUrls: properties.length ? [properties[0].siteUrl] : [],
    };
  }

  // Saves the property for THIS client + project only.
  async function saveProperty(project, account, site, userId) {
    return upsertProjectLink(prisma, project, account, site, userId);
  }

  // The saved Google authorization a project's property was resolved with —
  // only if it is still usable AND belongs to the office or this client.
  async function accountForLink(project, link) {
    if (!link) return null;
    let account = null;
    if (link.googleAccountRefId) {
      account = await accounts.findUnique({ where: { id: link.googleAccountRefId } });
      if (account && account.clientId != null && account.clientId !== project.clientId) account = null;
    } else {
      account = await getAccount(); // properties saved before website authorizations existed
    }
    return account && account.connectionStatus === STATUS.CONNECTED ? account : null;
  }

  // Real Search Console data for this project's saved property.
  async function fetchPerformance(project, account, link, query) {
    let siteUrl = link.propertyUrl;
    const coverage = gsc.propertyCoverage(siteUrl, project.websiteUrl);
    if (!coverage) {
      // Never query a property that doesn't belong to this project's website.
      throw httpError(409, "The saved property does not match this project's website URL.", GSC_ERRORS.PROPERTY_INVALID);
    }
    const q = gsc.applyPageScope(query, coverage.pageFilter);

    // Property was picked while a different Google account was saved:
    // confirm the current office account can still read it before querying.
    if (!link.googleAccountRefId && link.googleAccountId && account.googleAccountId && link.googleAccountId !== account.googleAccountId) {
      const sites = await withGoogle(account, (token) => gsc.listSites(token));
      const site = sites.find((s) => s.siteUrl === siteUrl);
      if (!site || !site.hasDataAccess) {
        throw httpError(403, noAccessMessage(account, siteUrl), GSC_ERRORS.PROPERTY_ACCESS_DENIED);
      }
      link = await links.update({
        where: { id: link.id },
        data: { googleAccountId: account.googleAccountId, googleAccountEmail: account.googleAccountEmail, propertyPermissionLevel: site.permissionLevel },
      });
    }

    let totalsRes;
    let rowsRes;
    try {
      [totalsRes, rowsRes] = await withGoogle(account, (token) => Promise.all([
        gsc.querySearchAnalytics(token, siteUrl, q.totalsBody),
        q.rowsBody ? gsc.querySearchAnalytics(token, siteUrl, q.rowsBody) : Promise.resolve(null),
      ]));
    } catch (err) {
      if (err.code === GSC_ERRORS.PROPERTY_ACCESS_DENIED || err.code === GSC_ERRORS.PROPERTY_NOT_FOUND) {
        const msg = noAccessMessage(account, siteUrl);
        await links.update({ where: { id: link.id }, data: { lastError: msg } }).catch(() => {});
        throw httpError(err.status, msg, err.code);
      }
      throw err;
    }

    const totalsRow = Array.isArray(totalsRes && totalsRes.rows) ? totalsRes.rows[0] : null;
    const rawRows = rowsRes && Array.isArray(rowsRes.rows) ? rowsRes.rows : [];
    const rows = rawRows.map((r) => ({
      key: Array.isArray(r.keys) ? r.keys[0] ?? null : null,
      keys: Array.isArray(r.keys) ? r.keys : [],
      ...gsc.mapMetricRow(r),
    }));
    const totals = totalsRow ? gsc.mapMetricRow(totalsRow) : null;
    const hasData = rows.length > 0 || !!(totals && (totals.impressions > 0 || totals.clicks > 0));

    if (link.lastError) links.update({ where: { id: link.id }, data: { lastError: null } }).catch(() => {});

    return {
      project: projectInfo(project),
      property: { siteUrl, type: link.propertyType || gsc.propertyType(siteUrl) },
      scope: {
        website: project.websiteUrl,
        pageFilter: coverage.pageFilter,
        wholeProperty: !coverage.pageFilter,
      },
      source: "google_search_console",
      range: q.range,
      searchType: q.searchType,
      dimension: q.dimension,
      filters: query.filters,
      totals: hasData ? totals : null,
      rows,
      rowCount: rows.length,
      startRow: q.startRow,
      rowLimit: q.rowLimit,
      hasMore: q.rowsBody ? rows.length === q.rowLimit : false,
      hasData,
      responseAggregationType: (rowsRes && rowsRes.responseAggregationType) || (totalsRes && totalsRes.responseAggregationType) || null,
      metricNotes: {
        position: POSITION_NOTE,
        ctr: "Click-through rate as a fraction (0–1) as reported by Google Search Console.",
        dataDelay: "Search Console data is usually delayed by about 2 days.",
      },
      fetchedAt: new Date().toISOString(),
    };
  }

  // Picks the best property for the project's website (across the office
  // account and this client's website authorizations) and saves it.
  // `exclude` is "<accountId>|<siteUrl>" of a combination that just failed.
  async function autoSelect(project, candidates, userId, exclude) {
    const resolution = await resolveForProject(project, candidates);
    const best = resolution.related.find((p) => `${p.account.id}|${p.siteUrl}` !== exclude) || null;
    if (!best) throw noPropertyError(project, candidates, resolution);
    const link = await saveProperty(project, best.account, best, userId);
    return { link, account: best.account };
  }

  // Shared by "Run Search Console" and GET /performance.
  async function performanceForProject(project, q, userId) {
    requireWebsite(project);
    const candidates = await getCandidates(project);
    let link = await findLink(project);
    let account = await accountForLink(project, link);
    let autoSelected = false;
    if (!link || !link.propertyUrl || !account || !gsc.propertyCoverage(link.propertyUrl, project.websiteUrl)) {
      ({ link, account } = await autoSelect(project, candidates, userId, null));
      autoSelected = true;
    }
    try {
      return { performance: await fetchPerformance(project, account, link, q), autoSelected, account };
    } catch (err) {
      const accessLost = err.code === GSC_ERRORS.PROPERTY_ACCESS_DENIED || err.code === GSC_ERRORS.PROPERTY_NOT_FOUND
        || err.code === GSC_ERRORS.RECONNECT_REQUIRED || err.code === GSC_ERRORS.INSUFFICIENT_SCOPE;
      if (!accessLost) throw err;
      let next;
      try {
        next = await autoSelect(project, await getCandidates(project).catch(() => candidates), userId, `${account.id}|${link.propertyUrl}`);
      } catch (resolveErr) {
        if (resolveErr.code === GSC_ERRORS.PROPERTY_NOT_FOUND || resolveErr.code === GSC_ERRORS.PROPERTY_ACCESS_DENIED) {
          // Nothing else covers the website → guidance + "Authorize website".
          err.extra = { ...(err.extra || {}), ...(resolveErr.extra || {}) };
          if (err.code === GSC_ERRORS.RECONNECT_REQUIRED || err.code === GSC_ERRORS.INSUFFICIENT_SCOPE) throw resolveErr;
        }
        throw err;
      }
      return { performance: await fetchPerformance(project, next.account, next.link, q), autoSelected: true, account: next.account };
    }
  }

  // ── Connect: build the Google authorize URL (first time / reconnect / change only)
  router.get("/search-console/connect/start", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      requireConfigured();
      const mode = CONNECT_MODES.has(String(req.query.mode || "")) ? String(req.query.mode) : "connect";
      const account = await getAccount();
      // A valid saved office account exists → never start OAuth again unless
      // the user explicitly asked to reconnect / change the Google account.
      if (account && account.connectionStatus === STATUS.CONNECTED && mode === "connect") {
        const link = await findLink(project);
        return res.json({ alreadyConnected: true, authorizeUrl: null, status: mapStatus(project, account, link) });
      }
      const state = jwt.sign(
        {
          purpose: STATE_PURPOSE,
          seoProjectId: project.id,
          clientId: project.clientId,
          userId: req.user.id,
          mode,
          nonce: crypto.randomBytes(16).toString("hex"),
        },
        stateSecret(),
        { expiresIn: STATE_TTL }
      );
      res.json({ alreadyConnected: false, authorizeUrl: gsc.buildAuthorizeUrl(state, gsc.OFFICE_SCOPES) });
    } catch (err) {
      sendError(res, err, "connect/start");
    }
  });

  // ── Connect: redeem the one-time grant → save as THE office account ─────
  router.post("/search-console/connect/finalize", async (req, res) => {
    try {
      const body = req.body || {};
      const project = await resolveProject(req, body);
      requireConfigured();
      const raw = typeof body.grant === "string" ? body.grant.trim() : "";
      if (!raw || raw.length > 200) throw httpError(400, "This connection link is invalid. Please connect again.", GSC_ERRORS.GRANT_INVALID);

      const grant = await grants.findUnique({ where: { tokenHash: hashGrant(raw) } });
      if (!grant || new Date(grant.expiresAt).getTime() <= Date.now()) {
        if (grant) await grants.delete({ where: { id: grant.id } }).catch(() => {});
        throw httpError(400, "This connection link expired or was already used. Please connect again.", GSC_ERRORS.GRANT_INVALID);
      }
      if (grant.userId !== req.user.id || grant.seoProjectId !== project.id) {
        // Burn it — a grant is only ever valid for the user + project that started the flow.
        await grants.delete({ where: { id: grant.id } }).catch(() => {});
        throw httpError(403, "This Google connection was started by a different user or for a different project.", GSC_ERRORS.GRANT_MISMATCH);
      }

      await grants.delete({ where: { id: grant.id } }).catch(() => {});
      const account = await saveOfficeAccount(prisma, {
        googleAccountId: grant.googleAccountId,
        googleAccountEmail: grant.googleAccountEmail,
        accessTokenEnc: grant.accessTokenEnc,
        refreshTokenEnc: grant.refreshTokenEnc,
        accessExpiresAt: grant.accessExpiresAt,
        grantedScopes: grant.grantedScopes,
        connectedById: req.user.id,
      });

      const link = await findLink(project);
      res.json(mapStatus(project, account, link));
    } catch (err) {
      sendError(res, err, "connect/finalize");
    }
  });

  async function statusFor(project) {
    const [account, link, websiteAccounts] = await Promise.all([getAccount(), findLink(project), getWebsiteAccounts(project)]);
    const linkAccount = await accountForLink(project, link);
    return mapStatus(project, account, link, { websiteAccounts, linkAccount });
  }

  // ── Status (office account + website authorizations + this project's property)
  router.get("/search-console/status", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      res.json(await statusFor(project));
    } catch (err) {
      sendError(res, err, "status");
    }
  });

  // ── Disconnect the office Google account (affects EVERY project) ───────
  // Client website authorizations and project property selections are kept.
  router.delete("/search-console/connection", async (req, res) => {
    try {
      const project = await resolveProject(req, { ...req.query, ...(req.body || {}) });
      const account = await getAccount();
      let revoked = false;
      if (account) {
        if (googleCrypto.isConfigured()) {
          const token = safeDecrypt(account.refreshTokenEnc) || safeDecrypt(account.accessTokenEnc);
          revoked = token ? await gsc.revokeToken(token) : false;
        }
        await accounts.deleteMany({ where: { clientId: null } });
      }
      res.json({ ...(await statusFor(project)), disconnected: true, revoked });
    } catch (err) {
      sendError(res, err, "disconnect");
    }
  });

  // ── Website authorization: shareable link (SEO person → website owner) ──
  // Opens Google with the central Review Desk OAuth client. Whoever signs in
  // must have VERIFIED Search Console access to this project's website — the
  // authorization is checked against Google and saved for this client only.
  router.post("/search-console/website-authorization", async (req, res) => {
    try {
      const project = await resolveProject(req, req.body || {});
      requireConfigured();
      requireWebsite(project);
      const invite = buildWebsiteInvite(project, req.user.id);
      res.json({ ...invite, website: websiteHost(project), project: projectInfo(project) });
    } catch (err) {
      sendError(res, err, "website-authorization");
    }
  });

  // Remove one of this client's website authorizations (revoked at Google).
  router.delete("/search-console/website-authorization", async (req, res) => {
    try {
      const source = { ...req.query, ...(req.body || {}) };
      const project = await resolveProject(req, source);
      const id = toInt(source.authorizationId);
      if (!id) throw httpError(400, "authorizationId required", GSC_ERRORS.INVALID_PARAMS);
      const account = await accounts.findUnique({ where: { id } });
      if (!account || account.clientId == null || account.clientId !== project.clientId) {
        throw httpError(404, "Website authorization not found", GSC_ERRORS.PROJECT_NOT_FOUND);
      }
      const token = safeDecrypt(account.refreshTokenEnc) || safeDecrypt(account.accessTokenEnc);
      const revoked = token ? await gsc.revokeToken(token).catch(() => false) : false;
      await accounts.delete({ where: { id } });
      res.json({ ...(await statusFor(project)), removed: true, revoked });
    } catch (err) {
      sendError(res, err, "website-authorization-delete");
    }
  });

  // ── Properties for THIS website (office + this client's authorizations) ─
  router.get("/search-console/properties", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      requireConfigured();
      requireWebsite(project);
      const candidates = await getCandidates(project);
      const link = await findLink(project);
      res.json(await buildProperties(project, candidates, link));
    } catch (err) {
      sendError(res, err, "properties");
    }
  });

  // ── Select a property for this project (validated against Google first)
  router.put("/search-console/property", async (req, res) => {
    try {
      const body = req.body || {};
      const project = await resolveProject(req, body);
      requireConfigured();
      requireWebsite(project);
      const siteUrl = typeof body.siteUrl === "string" ? body.siteUrl.trim() : "";
      if (!siteUrl) throw httpError(400, "siteUrl required", GSC_ERRORS.PROPERTY_REQUIRED);
      if (siteUrl.length > 2048) throw httpError(400, "siteUrl is too long", GSC_ERRORS.PROPERTY_INVALID);
      if (!gsc.propertyCoverage(siteUrl, project.websiteUrl)) {
        // Isolation: a project can only ever use a property of its own website.
        throw httpError(400, "This property does not belong to this project's website URL.", GSC_ERRORS.PROPERTY_INVALID);
      }
      const candidates = await getCandidates(project);
      const resolution = await resolveForProject(project, candidates);
      const match = resolution.related.find((p) => p.siteUrl === siteUrl);
      if (!match) {
        const listed = resolution.unverified.some((p) => p.siteUrl === siteUrl);
        throw httpError(listed ? 403 : 400,
          listed
            ? "The connected Google account is not a verified user of this property, so it has no Search Console data access."
            : "None of the connected Google accounts has access to this property.",
          GSC_ERRORS.PROPERTY_INVALID);
      }
      await saveProperty(project, match.account, match, req.user.id);
      res.json(await statusFor(project));
    } catch (err) {
      sendError(res, err, "property");
    }
  });

  // ── Search performance (real Search Console data only) ──────────────────
  router.get("/search-console/performance", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      requireConfigured();
      const q = gsc.buildPerformanceQuery(req.query); // validate before touching tokens
      const { performance } = await performanceForProject(project, q, req.user.id);
      res.json(performance);
    } catch (err) {
      sendError(res, err, "performance");
    }
  });

  // ── Run Search Console (the main button) ────────────────────────────────
  //  A. usable Google authorizations: office account + this client's website authorizations
  //  B/C. saved refresh tokens → access tokens (refreshed silently)
  //  D. property for THIS website resolved automatically (saved per project)
  //  E. performance fetched, page-filtered to the website when the property is broader
  //  F. no covering property → guidance + "Authorize website" (authorizeWebsite: true)
  //  G. never redirects to Google by itself.
  router.post("/search-console/run", async (req, res) => {
    try {
      const body = req.body || {};
      const project = await resolveProject(req, body);
      requireConfigured();
      const q = gsc.buildPerformanceQuery(body); // validate filters before any Google call
      const { performance, autoSelected } = await performanceForProject(project, q, req.user.id);
      res.json({ state: "ok", autoSelected, status: await statusFor(project), performance });
    } catch (err) {
      sendError(res, err, "run");
    }
  });

  // ── Auto-setup: add THIS project's website to Search Console ────────────
  //
  // Google only returns data for a website to an account that has VERIFIED
  // it (DNS TXT record, meta tag, or the site's Google Analytics / Tag
  // Manager). Review Desk automates everything it can:
  //   1. uses the saved office account (no Google login, no Cloud Console),
  //   2. tries silent verification (Analytics / Tag Manager / a record that
  //      is already in place),
  //   3. otherwise returns the exact DNS TXT record + meta tag to place once,
  //   4. "Verify now" re-checks, adds the property to Search Console and runs
  //      the report.
  // Everything is derived from the verified project's own websiteUrl only.

  const SILENT_METHODS = [
    ["domain", "DNS_TXT"],
    ["site", "META"],
    ["site", "ANALYTICS"],
    ["site", "TAG_MANAGER"],
  ];

  async function requireSetupAccount() {
    const account = await requireAccount();
    // Refresh first so grantedScopes reflects the current token.
    await getAccessToken(account);
    if (!gsc.hasSetupScopes(account.grantedScopes)) {
      throw httpError(403,
        `One-time step: ${account.googleAccountEmail || "the office Google account"} was connected with read-only access. `
        + "A developer must run \"node scripts/connectSearchConsole.js --force\" once on the server, sign in with the same account and allow "
        + "\"Manage Search Console\" and \"Site verification\". After that, websites can be added from here.",
        GSC_ERRORS.SETUP_SCOPE_MISSING);
    }
    return account;
  }

  function setupTargets(project) {
    requireWebsite(project);
    const targets = gsc.verificationTargets(project.websiteUrl);
    if (!targets) {
      throw httpError(400, "This project's website URL is not a valid domain. Edit the project's website URL first.", GSC_ERRORS.WEBSITE_REQUIRED);
    }
    return targets;
  }

  // Tries each method; returns the first that Google accepts, or null.
  // VERIFICATION_PENDING (token not found) just means "try the next one";
  // any other Google error (API disabled, reconnect, rate limit) is thrown.
  async function tryVerify(account, targets, methods) {
    const attempts = [];
    for (const [kind, method] of methods) {
      const target = targets[kind];
      try {
        await withGoogle(account, (token) => gsc.verifySite(token, target, method));
        attempts.push({ method, target: target.identifier, ok: true });
        console.log("[seo-search-console] setup verified", JSON.stringify({ method, target: target.identifier, attempts }));
        return { method, target, attempts };
      } catch (err) {
        attempts.push({ method, target: target.identifier, ok: false, code: err.code || null });
        if (err.code !== GSC_ERRORS.VERIFICATION_PENDING) throw err;
      }
    }
    console.log("[seo-search-console] setup not verified yet", JSON.stringify({ attempts }));
    return null;
  }

  // Verified → make sure the property is in the account's Search Console
  // (idempotent) and saved for THIS project.
  async function finishSetup(project, account, verified, userId) {
    try {
      await withGoogle(account, (token) => gsc.addSite(token, verified.target.propertyUrl));
    } catch (err) {
      if (err.code === GSC_ERRORS.API_DISABLED || err.code === GSC_ERRORS.INSUFFICIENT_SCOPE) throw err;
      console.warn("[seo-search-console] sites.add after verification failed (continuing):", err.code || err.message);
    }
    const site = {
      siteUrl: verified.target.propertyUrl,
      type: gsc.propertyType(verified.target.propertyUrl),
      permissionLevel: "siteOwner",
    };
    await saveProperty(project, account, site, userId);
  }

  async function alreadyAccessible(project) {
    const office = await getAccount();
    if (!office || office.connectionStatus !== STATUS.CONNECTED) return null;
    try {
      const r = await resolveForProject(project, [office]);
      return r.best;
    } catch {
      return null;
    }
  }

  // Step 1 — "Add website to Search Console"
  router.post("/search-console/setup/start", async (req, res) => {
    try {
      const project = await resolveProject(req, req.body || {});
      requireConfigured();
      const targets = setupTargets(project);

      if (await alreadyAccessible(project)) {
        return res.json({ state: "ready", website: websiteHost(project) });
      }

      const account = await requireSetupAccount();

      // Get the tokens first (Google expects a token request before a check).
      const [dnsToken, metaTag] = await withGoogle(account, (token) => Promise.all([
        gsc.getVerificationToken(token, targets.domain, "DNS_TXT"),
        gsc.getVerificationToken(token, targets.site, "META"),
      ]));

      const verified = await tryVerify(account, targets, SILENT_METHODS);
      if (verified) {
        await finishSetup(project, account, verified, req.user.id);
        return res.json({ state: "verified", method: verified.method, propertyUrl: verified.target.propertyUrl, website: websiteHost(project) });
      }

      res.json({
        state: "pending",
        website: websiteHost(project),
        accountEmail: account.googleAccountEmail || null,
        dns: { type: "TXT", host: targets.domain.identifier, name: "@", value: dnsToken, propertyUrl: targets.domain.propertyUrl },
        meta: { tag: metaTag, page: targets.site.identifier, propertyUrl: targets.site.propertyUrl },
      });
    } catch (err) {
      sendError(res, err, "setup/start");
    }
  });

  // Step 2 — "Verify now": re-check, add the property, run the report.
  router.post("/search-console/setup/verify", async (req, res) => {
    try {
      const body = req.body || {};
      const project = await resolveProject(req, body);
      requireConfigured();
      const targets = setupTargets(project);
      const account = await requireSetupAccount();

      const verified = await tryVerify(account, targets, SILENT_METHODS);
      if (!verified) {
        throw httpError(409,
          `Google could not find the verification record for ${websiteHost(project)} yet. `
          + "Check that the DNS TXT record (or the meta tag on the home page) is published exactly as shown. DNS changes can take from a few minutes up to a few hours — then click Verify now again.",
          GSC_ERRORS.VERIFICATION_PENDING);
      }
      await finishSetup(project, account, verified, req.user.id);

      const q = gsc.buildPerformanceQuery(body);
      let performance = null;
      let performanceError = null;
      try {
        ({ performance } = await performanceForProject(project, q, req.user.id));
      } catch (err) {
        performanceError = err.message || "Search Console data is not available yet.";
      }
      res.json({
        state: "ok",
        verified: true,
        method: verified.method,
        propertyUrl: verified.target.propertyUrl,
        newlyVerified: true,
        note: "Newly added websites can take 2–3 days before Google shows Search Console data.",
        status: await statusFor(project),
        performance,
        performanceError,
      });
    } catch (err) {
      sendError(res, err, "setup/verify");
    }
  });
};

// ── OAuth callback (mounted WITHOUT auth — see routes/searchConsoleOAuth.js)
function createOAuthCallbackHandler({ prisma }) {
  return async function searchConsoleOAuthCallback(req, res) {
    res.set?.("Referrer-Policy", "no-referrer");
    const { code, state, error } = req.query || {};

    // One-time server-side setup started from scripts/connectSearchConsole.js
    let setup = null;
    if (typeof state === "string" && state) {
      try {
        const decoded = jwt.verify(state, stateSecret());
        if (decoded && decoded.purpose === SETUP_PURPOSE) setup = decoded;
      } catch {
        setup = null;
      }
    }
    if (setup) return handleSetupCallback({ prisma, res, code, error });

    // Website authorization started from the "Authorize website" link
    let site = null;
    if (typeof state === "string" && state) {
      try {
        const decoded = jwt.verify(state, stateSecret());
        if (decoded && decoded.purpose === SITE_PURPOSE && toInt(decoded.seoProjectId) && toInt(decoded.clientId)) site = decoded;
      } catch {
        site = null;
      }
    }
    if (site) return handleWebsiteCallback({ prisma, res, code, error, payload: site });

    let payload = null;
    if (typeof state === "string" && state) {
      try {
        const decoded = jwt.verify(state, stateSecret());
        if (decoded && decoded.purpose === STATE_PURPOSE && toInt(decoded.seoProjectId) && toInt(decoded.clientId) && decoded.userId) {
          payload = decoded;
        }
      } catch {
        payload = null;
      }
    }

    const base = frontendUrl();
    const back = payload
      ? `${base}/seo/clients/${payload.clientId}/projects/${payload.seoProjectId}/search-console`
      : `${base}/seo/clients`;
    const redirect = (params) => {
      const url = new URL(back);
      Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
      return res.redirect(url.toString());
    };

    // Google echoes `state` on cancel too, so a cancel lands back on the project.
    if (error) return redirect({ gsc_error: error === "access_denied" ? "access_denied" : "oauth_error" });
    if (!payload) return redirect({ gsc_error: "state_invalid" });
    if (typeof code !== "string" || !code) return redirect({ gsc_error: "missing_code" });
    if (!configState().configured) return redirect({ gsc_error: "not_configured" });

    try {
      const project = await prisma.seoProject.findUnique({ where: { id: payload.seoProjectId } });
      if (!project || project.clientId !== payload.clientId) return redirect({ gsc_error: "state_invalid" });

      let tokens;
      try {
        tokens = await gsc.exchangeCode(code);
      } catch (err) {
        console.error("[seo-search-console] token exchange failed:", err.code, err.googleReason || "");
        return redirect({ gsc_error: err.code === GSC_ERRORS.NOT_CONFIGURED ? "not_configured" : "oauth_failed" });
      }

      if (!gsc.hasSearchConsoleScope(tokens.scope)) {
        gsc.revokeToken(tokens.accessToken).catch(() => {});
        return redirect({ gsc_error: "insufficient_scope" });
      }

      const raw = crypto.randomBytes(32).toString("base64url");
      await prisma.seoSearchConsoleOAuthGrant.create({
        data: {
          tokenHash: hashGrant(raw),
          seoProjectId: project.id,
          userId: payload.userId,
          googleAccountId: tokens.googleAccountId,
          googleAccountEmail: tokens.googleAccountEmail,
          accessTokenEnc: googleCrypto.encrypt(tokens.accessToken),
          refreshTokenEnc: tokens.refreshToken ? googleCrypto.encrypt(tokens.refreshToken) : null,
          accessExpiresAt: tokens.expiresAt,
          grantedScopes: tokens.scope,
          expiresAt: new Date(Date.now() + GRANT_TTL_MS),
        },
      });
      // Housekeeping: unredeemed grants are useless after their TTL.
      prisma.seoSearchConsoleOAuthGrant.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(() => {});

      return redirect({ gsc_grant: raw });
    } catch (err) {
      console.error("[seo-search-console] callback failed:", err && err.message ? err.message : err);
      return redirect({ gsc_error: "server_error" });
    }
  };
}

function escapeHtml(v) {
  return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function setupPage(res, status, ok, title, text) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title></head>
<body style="font-family:system-ui,Arial,sans-serif;background:#f4f6fb;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0">
<div style="background:#fff;border-radius:10px;padding:32px 36px;max-width:520px;box-shadow:0 4px 16px rgba(0,0,0,.08);text-align:center">
<div style="font-size:40px">${ok ? "&#9989;" : "&#9888;&#65039;"}</div>
<h2 style="margin:8px 0 12px;color:#1f299c">${escapeHtml(title)}</h2>
<p style="color:#444;line-height:1.5">${escapeHtml(text)}</p>
</div></body></html>`;
  res.set?.("Cache-Control", "no-store");
  return res.status(status).type("html").send(html);
}

async function handleSetupCallback({ prisma, res, code, error }) {
  if (error) {
    return setupPage(res, 400, false, "Google authorization cancelled", "Nothing was saved. Run the setup command again when you are ready.");
  }
  if (typeof code !== "string" || !code) {
    return setupPage(res, 400, false, "Missing authorization code", "Google did not return a code. Run the setup command again.");
  }
  if (!configState().configured) {
    return setupPage(res, 503, false, "Search Console is not configured", `Missing on the server: ${configState().missing.join(", ")}`);
  }
  try {
    const tokens = await gsc.exchangeCode(code);
    if (!gsc.hasSearchConsoleScope(tokens.scope)) {
      gsc.revokeToken(tokens.accessToken).catch(() => {});
      return setupPage(res, 400, false, "Search Console access not granted", "Run the setup command again and allow access to Google Search Console on the consent screen.");
    }
    const account = await saveOfficeAccount(prisma, {
      googleAccountId: tokens.googleAccountId,
      googleAccountEmail: tokens.googleAccountEmail,
      accessTokenEnc: googleCrypto.encrypt(tokens.accessToken),
      refreshTokenEnc: tokens.refreshToken ? googleCrypto.encrypt(tokens.refreshToken) : null,
      accessExpiresAt: tokens.expiresAt,
      grantedScopes: tokens.scope,
      connectedById: null,
    });
    console.log(`[seo-search-console] office Google account saved via setup: ${account.googleAccountEmail || "(no email)"}`);
    return setupPage(res, 200, true, "Google Search Console connected",
      `${account.googleAccountEmail || "The Google account"} is now saved for ReviewDesk. You can close this tab — every SEO project can now use "Run Search Console".`);
  } catch (err) {
    console.error("[seo-search-console] setup callback failed:", err.code || "", err.googleReason || err.message || "");
    return setupPage(res, err.status && err.status < 500 ? err.status : 502, false, "Could not complete the setup", err.message || "Please run the setup command again.");
  }
}

function hostLabel(websiteUrl) {
  try {
    return new URL(/^https?:\/\//i.test(websiteUrl) ? websiteUrl : `https://${websiteUrl}`).hostname.replace(/^www\./, "");
  } catch {
    return String(websiteUrl || "");
  }
}

async function loadInviteProject(prisma, payload) {
  const project = await prisma.seoProject.findUnique({ where: { id: toInt(payload.seoProjectId) } });
  if (!project || project.clientId !== toInt(payload.clientId) || !project.websiteUrl) return null;
  return project;
}

// GET /api/search-console/authorize-website?t=<signed link> (no login needed:
// the website owner may not have a Review Desk account). Verifies the signed,
// expiring link and sends the browser to Google's consent screen of the
// central Review Desk OAuth client.
function createWebsiteAuthorizeHandler({ prisma }) {
  return async function authorizeWebsite(req, res) {
    res.set?.("Referrer-Policy", "no-referrer");
    let payload = null;
    try {
      const decoded = jwt.verify(String((req.query || {}).t || ""), stateSecret());
      if (decoded && decoded.purpose === INVITE_PURPOSE && toInt(decoded.seoProjectId) && toInt(decoded.clientId)) payload = decoded;
    } catch {
      payload = null;
    }
    if (!payload) {
      return setupPage(res, 400, false, "This authorization link is invalid or expired", "Ask your SEO contact for a new \"Authorize website\" link from Review Desk.");
    }
    if (!configState().configured) {
      return setupPage(res, 503, false, "Search Console is not configured", "Please contact your SEO contact.");
    }
    const project = await loadInviteProject(prisma, payload);
    if (!project) {
      return setupPage(res, 404, false, "Project not found", "This website is no longer set up in Review Desk. Ask your SEO contact for a new link.");
    }
    const state = jwt.sign(
      {
        purpose: SITE_PURPOSE,
        seoProjectId: project.id,
        clientId: project.clientId,
        userId: payload.userId || null,
        nonce: crypto.randomBytes(16).toString("hex"),
      },
      stateSecret(),
      { expiresIn: SITE_STATE_TTL }
    );
    return res.redirect(gsc.buildAuthorizeUrl(state));
  };
}

// Google redirect for a website authorization. The token is saved ONLY if the
// Google account really has verified Search Console access to this project's
// website — otherwise it is revoked and nothing is stored.
async function handleWebsiteCallback({ prisma, res, code, error, payload }) {
  const project = await loadInviteProject(prisma, payload).catch(() => null);
  const site = project ? hostLabel(project.websiteUrl) : "this website";
  if (error) {
    return setupPage(res, 400, false, "Authorization cancelled", `Nothing was saved. You can open the link again to authorize ${site}.`);
  }
  if (!project) return setupPage(res, 404, false, "Project not found", "This website is no longer set up in Review Desk.");
  if (typeof code !== "string" || !code) return setupPage(res, 400, false, "Missing authorization code", "Please open the authorization link again.");
  if (!configState().configured) return setupPage(res, 503, false, "Search Console is not configured", "Please contact your SEO contact.");

  let tokens;
  try {
    tokens = await gsc.exchangeCode(code);
  } catch (err) {
    console.error("[seo-search-console] website authorization exchange failed:", err.code || "", err.googleReason || err.message || "");
    return setupPage(res, 502, false, "Could not complete the authorization", "Please open the authorization link again.");
  }
  const revoke = () => gsc.revokeToken(tokens.refreshToken || tokens.accessToken).catch(() => {});
  if (!gsc.hasSearchConsoleScope(tokens.scope)) {
    revoke();
    return setupPage(res, 400, false, "Search Console access not granted", "Open the link again and allow access to Google Search Console on the consent screen.");
  }

  let sites;
  try {
    sites = await gsc.listSites(tokens.accessToken);
  } catch (err) {
    revoke();
    return setupPage(res, 502, false, "Could not read Search Console", err.message || "Please try again.");
  }
  const resolution = gsc.resolvePropertyForWebsite(sites, project.websiteUrl);
  const who = tokens.googleAccountEmail || "This Google account";
  if (!resolution.best) {
    revoke(); // nothing is stored for an account without verified access
    const text = resolution.unverified.length
      ? `${who} is listed on ${site}'s Search Console property but is not a verified user, so Google gives no data. Sign in with the property owner's account, or have the owner make this account a Full or Restricted user.`
      : `${who} has no Google Search Console property for ${site}. Sign in with the Google account that owns ${site} in Search Console (or has been added as a user), then try the link again.`;
    return setupPage(res, 403, false, `No Search Console access to ${site}`, text);
  }

  try {
    const account = await saveWebsiteAccount(prisma, project.clientId, {
      googleAccountId: tokens.googleAccountId,
      googleAccountEmail: tokens.googleAccountEmail,
      accessTokenEnc: googleCrypto.encrypt(tokens.accessToken),
      refreshTokenEnc: tokens.refreshToken ? googleCrypto.encrypt(tokens.refreshToken) : null,
      accessExpiresAt: tokens.expiresAt,
      grantedScopes: tokens.scope,
      connectedById: payload.userId || null,
    });
    await upsertProjectLink(prisma, project, account, resolution.best, payload.userId || null);
    console.log(`[seo-search-console] website authorization saved for client ${project.clientId}, project ${project.id}`);
    return setupPage(res, 200, true, `Search Console connected for ${site}`,
      `${who} authorized Review Desk to read Search Console data for ${site} (property ${resolution.best.siteUrl}). You can close this tab — the report is now available in Review Desk.`);
  } catch (err) {
    revoke();
    console.error("[seo-search-console] website authorization save failed:", err.code || "", err.message || "");
    return setupPage(res, err.status && err.status < 500 ? err.status : 500, false, "Could not save the authorization", err.message || "Please try again.");
  }
}

module.exports.createOAuthCallbackHandler = createOAuthCallbackHandler;
module.exports.createWebsiteAuthorizeHandler = createWebsiteAuthorizeHandler;
module.exports.AUTHORIZE_WEBSITE_ROUTE = AUTHORIZE_WEBSITE_ROUTE;
module.exports.buildSetupAuthorizeUrl = buildSetupAuthorizeUrl;
module.exports.saveOfficeAccount = saveOfficeAccount;
module.exports.helpers = { mapStatus, hashGrant, configState, toInt, STATUS, STATE_PURPOSE, SETUP_PURPOSE, SITE_PURPOSE, INVITE_PURPOSE, POSITION_NOTE };
