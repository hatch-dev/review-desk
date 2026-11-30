// Google OAuth 2.0 + Search Console API client for the SEO dashboard.
//
// Everything that talks to Google lives here so routes never build Google
// URLs or parse Google error payloads themselves. No Google SDK dependency —
// plain fetch, same as the LinkedIn / Facebook / X integrations.
//
// Security notes:
//  - GOOGLE_CLIENT_SECRET only ever leaves this process in the server-to-server
//    token / refresh / revoke requests below. It is never returned to a route.
//  - Access and refresh tokens are handled as plaintext only in memory here;
//    persistence (encrypted) is the caller's job — see seoSearchConsoleRoutes.js.
const { GSC_ERRORS } = require("./seoSearchConsoleErrors");

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const API_BASE = "https://www.googleapis.com/webmasters/v3";

// Read-only Search Console access is all this feature needs (list properties,
// query search analytics). openid + email identify which Google account was
// connected so the UI can show it — no other profile data is requested.
const GSC_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
// Full "webmasters" scope also permits reads, so accept it if a token has it.
const GSC_READ_SCOPES = [GSC_SCOPE, "https://www.googleapis.com/auth/webmasters"];
const SCOPES = ["openid", "email", GSC_SCOPE];
// The OFFICE account additionally needs to ADD sites to Search Console and
// VERIFY them (auto-setup for new SEO projects). Website owners who use
// "Authorize website" still only grant read-only access (SCOPES above).
const GSC_MANAGE_SCOPE = "https://www.googleapis.com/auth/webmasters";
const SITE_VERIFICATION_SCOPE = "https://www.googleapis.com/auth/siteverification";
const OFFICE_SCOPES = ["openid", "email", GSC_MANAGE_SCOPE, SITE_VERIFICATION_SCOPE];
const SITE_VERIFICATION_BASE = "https://www.googleapis.com/siteVerification/v1";

// Permission levels from sites.list. siteUnverifiedUser has no data access.
const DATA_PERMISSION_LEVELS = new Set(["siteOwner", "siteFullUser", "siteRestrictedUser"]);

const SEARCH_TYPES = ["web", "image", "video", "news"];
const DIMENSIONS = ["query", "page", "country", "device", "date"];
const DEVICES = ["DESKTOP", "MOBILE", "TABLET"];
const MAX_ROW_LIMIT = 1000;

// Express path of the OAuth callback (mounted at /api/search-console in
// server.js). GOOGLE_REDIRECT_URI's path must end with CALLBACK_PATH — any
// prefix before it (e.g. /review-desk) belongs to the reverse proxy.
const CALLBACK_ROUTE = "/callback";
const CALLBACK_PATH = `/api/search-console${CALLBACK_ROUTE}`;
const REQUEST_TIMEOUT_MS = 20000;

// Swappable so tests can run against a mocked Google without network access.
let fetchImpl = (...args) => globalThis.fetch(...args);
function setFetch(fn) {
  fetchImpl = fn || ((...args) => globalThis.fetch(...args));
}

class GoogleApiError extends Error {
  constructor(status, code, message, details = {}) {
    super(message);
    this.name = "GoogleApiError";
    this.status = status; // HTTP status this API should respond with
    this.code = code; // stable machine code for the frontend
    this.googleStatus = details.googleStatus ?? null;
    this.googleReason = details.googleReason ?? null;
    this.retryAfter = details.retryAfter ?? null;
  }
}

function getConfig() {
  return {
    clientId: process.env.GOOGLE_CLIENT_ID || "",
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
    redirectUri: process.env.GOOGLE_REDIRECT_URI || "",
  };
}

function missingConfig() {
  const cfg = getConfig();
  const missing = [];
  if (!cfg.clientId) missing.push("GOOGLE_CLIENT_ID");
  if (!cfg.clientSecret) missing.push("GOOGLE_CLIENT_SECRET");
  if (!cfg.redirectUri) missing.push("GOOGLE_REDIRECT_URI");
  else if (!redirectUriLooksValid(cfg.redirectUri)) {
    missing.push(`GOOGLE_REDIRECT_URI (must be an absolute URL ending with ${CALLBACK_PATH})`);
  }
  return missing;
}

// Catches the most common misconfiguration (wrong callback path / typo)
// before the user gets Google's redirect_uri_mismatch error page.
function redirectUriLooksValid(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") return false;
    return url.pathname.replace(/\/$/, "").endsWith(CALLBACK_PATH) && !url.search && !url.hash;
  } catch {
    return false;
  }
}

function buildAuthorizeUrl(state, scopes = SCOPES) {
  const cfg = getConfig();
  const url = new URL(AUTH_URL);
  url.searchParams.set("client_id", cfg.clientId);
  url.searchParams.set("redirect_uri", cfg.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", scopes.join(" "));
  url.searchParams.set("state", state);
  // offline + consent → Google issues a refresh token every time, so a
  // reconnect always leaves the project with a working refresh token.
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent select_account");
  url.searchParams.set("include_granted_scopes", "true");
  return url.toString();
}

function hasSearchConsoleScope(scopeString) {
  const granted = new Set(String(scopeString || "").split(/\s+/).filter(Boolean));
  return GSC_READ_SCOPES.some((s) => granted.has(s));
}

// Office account can add + verify sites (auto-setup) only with both scopes.
function hasSetupScopes(scopeString) {
  const granted = new Set(String(scopeString || "").split(/\s+/).filter(Boolean));
  return granted.has(GSC_MANAGE_SCOPE) && granted.has(SITE_VERIFICATION_SCOPE);
}

// The id_token comes straight from Google's token endpoint over TLS, so its
// payload can be read without re-verifying the signature (per Google's
// OpenID Connect docs). Only sub + email are used, for display/identity.
function decodeIdToken(idToken) {
  if (!idToken || typeof idToken !== "string") return {};
  const parts = idToken.split(".");
  if (parts.length < 2) return {};
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return { sub: payload.sub || null, email: payload.email || null };
  } catch {
    return {};
  }
}

async function timedFetch(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetchImpl(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err instanceof GoogleApiError) throw err;
    const timedOut = err && err.name === "AbortError";
    throw new GoogleApiError(
      502,
      GSC_ERRORS.UNREACHABLE,
      timedOut ? "Google did not respond in time. Please try again." : "Could not reach Google. Please try again."
    );
  } finally {
    clearTimeout(timer);
  }
}

async function readJson(res) {
  try {
    return await res.json();
  } catch {
    return {};
  }
}

// ── OAuth token endpoint ─────────────────────────────────────────────────

function mapTokenEndpointError(res, data) {
  const err = data && data.error;
  if (err === "invalid_grant") {
    return new GoogleApiError(409, GSC_ERRORS.RECONNECT_REQUIRED,
      "Google no longer accepts this connection (it was revoked or expired). Please reconnect Google Search Console.",
      { googleStatus: res.status, googleReason: err });
  }
  if (err === "invalid_client" || err === "unauthorized_client") {
    return new GoogleApiError(503, GSC_ERRORS.NOT_CONFIGURED,
      "Google rejected this app's OAuth credentials. Check GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET.",
      { googleStatus: res.status, googleReason: err });
  }
  if (err === "redirect_uri_mismatch") {
    return new GoogleApiError(503, GSC_ERRORS.NOT_CONFIGURED,
      "GOOGLE_REDIRECT_URI does not match an authorized redirect URI in Google Cloud Console.",
      { googleStatus: res.status, googleReason: err });
  }
  if (res.status === 429) {
    return new GoogleApiError(429, GSC_ERRORS.RATE_LIMITED, "Google is rate limiting requests. Please wait and try again.",
      { googleStatus: res.status, googleReason: err || null, retryAfter: res.headers?.get?.("retry-after") || null });
  }
  return new GoogleApiError(502, GSC_ERRORS.OAUTH_FAILED,
    "Google could not complete the sign-in. Please try connecting again.",
    { googleStatus: res.status, googleReason: err || null });
}

async function exchangeCode(code) {
  const cfg = getConfig();
  const res = await timedFetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: cfg.redirectUri,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
    }),
  });
  const data = await readJson(res);
  if (!res.ok || !data.access_token) throw mapTokenEndpointError(res, data);
  const identity = decodeIdToken(data.id_token);
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || null,
    expiresAt: new Date(Date.now() + (Number(data.expires_in) || 3600) * 1000),
    scope: data.scope || "",
    googleAccountId: identity.sub || null,
    googleAccountEmail: identity.email || null,
  };
}

async function refreshAccessToken(refreshToken) {
  const cfg = getConfig();
  const res = await timedFetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
    }),
  });
  const data = await readJson(res);
  if (!res.ok || !data.access_token) throw mapTokenEndpointError(res, data);
  return {
    accessToken: data.access_token,
    // Google normally keeps the same refresh token; only replace it if a new one is returned.
    refreshToken: data.refresh_token || null,
    expiresAt: new Date(Date.now() + (Number(data.expires_in) || 3600) * 1000),
    scope: data.scope || null,
  };
}

// Best-effort: a failed revoke must never block a local disconnect.
async function revokeToken(token) {
  if (!token) return false;
  try {
    const res = await timedFetch(REVOKE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// ── Search Console API ───────────────────────────────────────────────────

const RATE_LIMIT_REASONS = new Set(["rateLimitExceeded", "userRateLimitExceeded", "quotaExceeded", "dailyLimitExceeded", "RATE_LIMIT_EXCEEDED"]);
const SCOPE_REASONS = new Set(["insufficientPermissions", "ACCESS_TOKEN_SCOPE_INSUFFICIENT"]);

function mapApiError(res, data, context = {}) {
  const e = (data && data.error) || {};
  const reason = (Array.isArray(e.errors) && e.errors[0] && e.errors[0].reason)
    || (Array.isArray(e.details) && e.details.find((d) => d && d.reason)?.reason)
    || e.status
    || null;
  const googleMessage = typeof e.message === "string" ? e.message : "";
  const details = { googleStatus: res.status, googleReason: reason, retryAfter: res.headers?.get?.("retry-after") || null };

  if (res.status === 403 && (reason === "accessNotConfigured" || reason === "SERVICE_DISABLED" || /has not been used in project|is disabled/i.test(googleMessage))) {
    const api = (/site\s*verification/i.test(googleMessage) || context.api === "siteVerification") ? "Site Verification API" : "Google Search Console API";
    return new GoogleApiError(503, GSC_ERRORS.API_DISABLED,
      `The ${api} is not enabled in the Review Desk Google Cloud project. Enable it once in Google Cloud Console → APIs & Services → Library, wait a minute, then try again.`, details);
  }
  if (res.status === 401) {
    return new GoogleApiError(409, GSC_ERRORS.RECONNECT_REQUIRED,
      "The Google Search Console connection has expired. Please reconnect.", details);
  }
  if (res.status === 429 || RATE_LIMIT_REASONS.has(reason)) {
    return new GoogleApiError(429, GSC_ERRORS.RATE_LIMITED,
      "Google Search Console rate limit reached. Please wait a moment and try again.", details);
  }
  if (res.status === 403 && SCOPE_REASONS.has(reason)) {
    return new GoogleApiError(403, GSC_ERRORS.INSUFFICIENT_SCOPE,
      "The connected Google account did not grant Search Console access. Reconnect and allow Search Console access.", details);
  }
  if (res.status === 403) {
    return new GoogleApiError(403, context.siteUrl ? GSC_ERRORS.PROPERTY_ACCESS_DENIED : GSC_ERRORS.PERMISSION_DENIED,
      context.siteUrl
        ? "The connected Google account no longer has access to this Search Console property."
        : "The connected Google account does not have permission for this Search Console request.", details);
  }
  if (res.status === 404) {
    return new GoogleApiError(404, GSC_ERRORS.PROPERTY_NOT_FOUND,
      "This Search Console property was not found for the connected Google account.", details);
  }
  if (res.status === 400) {
    return new GoogleApiError(400, GSC_ERRORS.BAD_REQUEST,
      googleMessage ? `Google Search Console rejected the request: ${googleMessage}` : "Google Search Console rejected the request.", details);
  }
  return new GoogleApiError(502, GSC_ERRORS.UPSTREAM_ERROR,
    "Google Search Console returned an unexpected error. Please try again later.", details);
}

async function apiRequest(accessToken, method, path, body, context) {
  const res = await timedFetch(`${API_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await readJson(res);
  if (!res.ok) throw mapApiError(res, data, context);
  return data;
}

function propertyType(siteUrl) {
  return String(siteUrl || "").startsWith("sc-domain:") ? "DOMAIN" : "URL_PREFIX";
}

function mapSite(entry) {
  const siteUrl = entry.siteUrl;
  const type = propertyType(siteUrl);
  return {
    siteUrl,
    type,
    displayName: type === "DOMAIN" ? siteUrl.slice("sc-domain:".length) : siteUrl,
    permissionLevel: entry.permissionLevel || null,
    hasDataAccess: DATA_PERMISSION_LEVELS.has(entry.permissionLevel),
  };
}

async function listSites(accessToken) {
  const data = await apiRequest(accessToken, "GET", "/sites");
  return (Array.isArray(data.siteEntry) ? data.siteEntry : [])
    .filter((s) => s && typeof s.siteUrl === "string")
    .map(mapSite);
}

async function querySearchAnalytics(accessToken, siteUrl, body) {
  return apiRequest(
    accessToken,
    "POST",
    `/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
    body,
    { siteUrl }
  );
}

// PUT sites/{siteUrl} — adds the property to the account's Search Console.
// Idempotent. Needs the full "webmasters" scope.
async function addSite(accessToken, siteUrl) {
  return apiRequest(accessToken, "PUT", `/sites/${encodeURIComponent(siteUrl)}`, null, { siteUrl });
}

// ── Site Verification API (auto-setup) ───────────────────────────────────
// Targets for one website:
//   domain → { type: "INET_DOMAIN", identifier: "example.com" }  → property "sc-domain:example.com"
//   site   → { type: "SITE", identifier: "https://www.example.com/" } → URL-prefix property
function verificationTargets(websiteUrl) {
  const site = parseWebsite(websiteUrl);
  if (!site || !site.host || !site.host.includes(".")) return null;
  const bare = stripWww(site.host);
  const scheme = site.scheme === "http" ? "http" : "https";
  const prefix = `${scheme}://${site.host}/`;
  return {
    domain: { type: "INET_DOMAIN", identifier: bare, propertyUrl: `sc-domain:${bare}` },
    site: { type: "SITE", identifier: prefix, propertyUrl: prefix },
  };
}

async function verificationRequest(accessToken, path, body) {
  const res = await timedFetch(`${SITE_VERIFICATION_BASE}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await readJson(res);
  if (!res.ok) {
    // 400 = Google could not find the token on the site / DNS yet.
    if (res.status === 400) {
      const e = (data && data.error) || {};
      throw new GoogleApiError(409, GSC_ERRORS.VERIFICATION_PENDING,
        typeof e.message === "string" && e.message ? e.message : "Google could not verify the website yet.",
        { googleStatus: 400, googleReason: (Array.isArray(e.errors) && e.errors[0] && e.errors[0].reason) || null });
    }
    throw mapApiError(res, data, { api: "siteVerification" });
  }
  return data;
}

// Returns the value to place: DNS_TXT → "google-site-verification=…",
// META → the full <meta …> tag, FILE → the file name.
async function getVerificationToken(accessToken, target, method) {
  const data = await verificationRequest(accessToken, "/token", {
    site: { type: target.type, identifier: target.identifier },
    verificationMethod: method,
  });
  return typeof data.token === "string" ? data.token : null;
}

// Asks Google to check the site now. Resolves when verified; throws
// VERIFICATION_PENDING when the token/tag isn't found (yet).
async function verifySite(accessToken, target, method) {
  return verificationRequest(accessToken, `/webResource?verificationMethod=${encodeURIComponent(method)}`, {
    site: { type: target.type, identifier: target.identifier },
  });
}

// ── Property ↔ project matching ─────────────────────────────────────────

function hostOf(url) {
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return null;
  }
}

function stripWww(host) {
  return host && host.startsWith("www.") ? host.slice(4) : host;
}

// True when a property plausibly covers the project's website. Domain
// properties cover every subdomain + protocol; URL-prefix properties must
// share the host (www-insensitive) with the project URL.
function propertyMatchesWebsite(siteUrl, websiteUrl) {
  return !!propertyCoverage(siteUrl, websiteUrl);
}

// ── Automatic property resolution for a project website ─────────────────
//
// The office Google account can see MANY clients' properties. For a project
// we only ever consider properties that cover THAT project's website, rank
// them, and — when the property is broader than the website (a Domain
// property for a subdomain project, or a URL-prefix/Domain property for a
// project that is one section of a site) — return a page filter so Google
// only returns rows for the project's own URLs. Unrelated properties are
// never returned, so they can never be shown or selected for a project.

function parseWebsite(url) {
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    const path = u.pathname.replace(/\/+$/, "") || "/";
    return { scheme: u.protocol.replace(":", "").toLowerCase(), host: u.hostname.toLowerCase().replace(/\.$/, ""), path };
  } catch {
    return null;
  }
}

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// RE2 regex (Search Console "includingRegex") matching only the project's pages.
function pageScopeRegex(site, { allowWww }) {
  const host = allowWww ? `(www\\.)?${escapeRe(stripWww(site.host))}` : escapeRe(site.host);
  const path = site.path === "/" ? "" : escapeRe(site.path);
  return `^https?://${host}${path}([/?#]|$)`;
}

function pathCovers(propPath, sitePath) {
  if (propPath === "/") return true;
  return sitePath === propPath || sitePath.startsWith(`${propPath}/`);
}

// How (and whether) one property covers a project website. Returns null when
// it does not cover it. Lower tier = better match.
function propertyCoverage(siteUrl, websiteUrl) {
  const site = parseWebsite(websiteUrl);
  if (!site || !site.host) return null;

  if (propertyType(siteUrl) === "DOMAIN") {
    const domain = siteUrl.slice("sc-domain:".length).toLowerCase().replace(/\.$/, "");
    const bare = stripWww(site.host);
    if (bare === domain) {
      // Whole site: every protocol + www/non-www. A sub-section needs a page filter.
      if (site.path === "/") return { tier: 1, pageFilter: null, exactScope: true };
      return { tier: 4, pageFilter: pageScopeRegex(site, { allowWww: true }), exactScope: false };
    }
    if (site.host.endsWith(`.${domain}`)) {
      // Project is a subdomain of this Domain property → only that subdomain's pages.
      return { tier: 4, pageFilter: pageScopeRegex(site, { allowWww: false }), exactScope: false };
    }
    return null;
  }

  const prop = parseWebsite(siteUrl);
  if (!prop || !prop.host) return null;
  const sameHost = prop.host === site.host;
  const wwwVariant = !sameHost && stripWww(prop.host) === stripWww(site.host);
  if (!sameHost && !wwwVariant) return null;
  if (!pathCovers(prop.path, site.path)) return null; // property is narrower than the website → incomplete, never used
  const sameScheme = prop.scheme === site.scheme;
  if (prop.path === site.path) {
    if (sameHost && sameScheme) return { tier: 2, pageFilter: null, exactScope: true };
    // www/non-www or http/https variant of the same site; same scheme preferred.
    return { tier: sameScheme ? 3 : 3.5, pageFilter: null, exactScope: true };
  }
  return { tier: 5, pageFilter: pageScopeRegex(site, { allowWww: false }), exactScope: false };
}

const PERMISSION_RANK = { siteOwner: 0, siteFullUser: 1, siteRestrictedUser: 2 };

// sites: output of listSites(). Returns
//   { best, related, unverified }
//   best       → the property to use (or null), with its coverage
//   related    → every accessible property covering the website, best first
//   unverified → covering properties the account is listed on but cannot read
function resolvePropertyForWebsite(sites, websiteUrl) {
  const related = [];
  const unverified = [];
  for (const s of sites || []) {
    const coverage = propertyCoverage(s.siteUrl, websiteUrl);
    if (!coverage) continue;
    const entry = { ...s, coverage };
    if (s.hasDataAccess) related.push(entry);
    else unverified.push(entry);
  }
  related.sort((a, b) => (a.coverage.tier - b.coverage.tier)
    || ((PERMISSION_RANK[a.permissionLevel] ?? 9) - (PERMISSION_RANK[b.permissionLevel] ?? 9))
    || a.siteUrl.localeCompare(b.siteUrl));
  return { best: related[0] || null, related, unverified };
}

// Adds the project page-scope filter to both query bodies (AND with any user filters).
function applyPageScope(q, pageFilter) {
  if (!pageFilter) return q;
  const scopeFilter = { dimension: "page", operator: "includingRegex", expression: pageFilter };
  const add = (body) => {
    if (!body) return body;
    const groups = body.dimensionFilterGroups ? body.dimensionFilterGroups.map((g) => ({ ...g, filters: [...g.filters] })) : [{ groupType: "and", filters: [] }];
    groups[0].filters.push(scopeFilter);
    return { ...body, dimensionFilterGroups: groups };
  };
  return { ...q, totalsBody: add(q.totalsBody), rowsBody: add(q.rowsBody) };
}

// ── Performance query building ───────────────────────────────────────────

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function toDateString(d) {
  return d.toISOString().slice(0, 10);
}

function parseDate(value) {
  if (typeof value !== "string" || !DATE_RE.test(value)) return null;
  const d = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || toDateString(d) !== value ? null : d;
}

// Search Console data lags ~2 days, and keeps 16 months of history.
function defaultRange(now = new Date()) {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 2));
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 27);
  return { startDate: toDateString(start), endDate: toDateString(end) };
}

function earliestAllowedDate(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 16, now.getUTCDate()));
}

function validationError(message, code = GSC_ERRORS.INVALID_PARAMS) {
  return new GoogleApiError(400, code, message);
}

// Turns validated query-string input into a searchAnalytics request pair:
// one aggregate (no dimensions) for totals, one with the chosen dimension.
function buildPerformanceQuery(input = {}, now = new Date()) {
  const defaults = defaultRange(now);
  const startDate = input.startDate || defaults.startDate;
  const endDate = input.endDate || defaults.endDate;
  const start = parseDate(startDate);
  const end = parseDate(endDate);
  if (!start || !end) throw validationError("startDate and endDate must be valid dates in YYYY-MM-DD format", GSC_ERRORS.INVALID_DATE_RANGE);
  if (start > end) throw validationError("startDate must be on or before endDate", GSC_ERRORS.INVALID_DATE_RANGE);
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (end > today) throw validationError("endDate cannot be in the future", GSC_ERRORS.INVALID_DATE_RANGE);
  if (start < earliestAllowedDate(now)) throw validationError("Search Console only keeps about 16 months of data — choose a later startDate", GSC_ERRORS.INVALID_DATE_RANGE);

  const dimension = input.dimension ? String(input.dimension) : "query";
  if (dimension !== "none" && !DIMENSIONS.includes(dimension)) {
    throw validationError(`dimension must be one of: none, ${DIMENSIONS.join(", ")}`);
  }

  const searchType = input.searchType ? String(input.searchType) : "web";
  if (!SEARCH_TYPES.includes(searchType)) throw validationError(`searchType must be one of: ${SEARCH_TYPES.join(", ")}`);

  const filters = [];
  if (input.country) {
    const country = String(input.country).trim().toLowerCase();
    if (!/^[a-z]{3}$/.test(country)) throw validationError("country must be an ISO 3166-1 alpha-3 code, e.g. ind, usa, gbr");
    filters.push({ dimension: "country", operator: "equals", expression: country });
  }
  if (input.device) {
    const device = String(input.device).trim().toUpperCase();
    if (!DEVICES.includes(device)) throw validationError(`device must be one of: ${DEVICES.join(", ")}`);
    filters.push({ dimension: "device", operator: "equals", expression: device });
  }
  if (input.query) {
    const q = String(input.query).trim();
    if (q.length > 500) throw validationError("query filter is too long");
    if (q) filters.push({ dimension: "query", operator: "contains", expression: q });
  }
  if (input.page) {
    const p = String(input.page).trim();
    if (p.length > 2048) throw validationError("page filter is too long");
    if (p) filters.push({ dimension: "page", operator: "contains", expression: p });
  }

  let rowLimit = 100;
  if (input.rowLimit !== undefined && input.rowLimit !== "") {
    rowLimit = Number(input.rowLimit);
    if (!Number.isInteger(rowLimit) || rowLimit < 1 || rowLimit > MAX_ROW_LIMIT) {
      throw validationError(`rowLimit must be an integer between 1 and ${MAX_ROW_LIMIT}`);
    }
  }
  let startRow = 0;
  if (input.startRow !== undefined && input.startRow !== "") {
    startRow = Number(input.startRow);
    if (!Number.isInteger(startRow) || startRow < 0) throw validationError("startRow must be a non-negative integer");
  }

  const base = { startDate, endDate, type: searchType };
  if (filters.length) base.dimensionFilterGroups = [{ groupType: "and", filters }];

  return {
    range: { startDate, endDate },
    dimension,
    searchType,
    filters: {
      country: input.country ? String(input.country).trim().toLowerCase() : null,
      device: input.device ? String(input.device).trim().toUpperCase() : null,
      query: input.query ? String(input.query).trim() || null : null,
      page: input.page ? String(input.page).trim() || null : null,
    },
    rowLimit,
    startRow,
    totalsBody: { ...base },
    rowsBody: dimension === "none" ? null : { ...base, dimensions: [dimension], rowLimit, startRow },
  };
}

function round(value, digits) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

function mapMetricRow(row) {
  return {
    clicks: typeof row.clicks === "number" ? row.clicks : 0,
    impressions: typeof row.impressions === "number" ? row.impressions : 0,
    ctr: round(row.ctr, 4), // fraction 0–1, as returned by Google
    position: round(row.position, 1), // Search Console average position
  };
}

module.exports = {
  GoogleApiError,
  SCOPES,
  OFFICE_SCOPES,
  hasSetupScopes,
  addSite,
  verificationTargets,
  getVerificationToken,
  verifySite,
  GSC_SCOPE,
  CALLBACK_ROUTE,
  CALLBACK_PATH,
  redirectUriLooksValid,
  DIMENSIONS,
  DEVICES,
  SEARCH_TYPES,
  getConfig,
  missingConfig,
  buildAuthorizeUrl,
  hasSearchConsoleScope,
  decodeIdToken,
  exchangeCode,
  refreshAccessToken,
  revokeToken,
  listSites,
  querySearchAnalytics,
  propertyType,
  propertyMatchesWebsite,
  buildPerformanceQuery,
  propertyCoverage,
  resolvePropertyForWebsite,
  applyPageScope,
  defaultRange,
  mapMetricRow,
  mapApiError,
  setFetch,
};
