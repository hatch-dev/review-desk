// Offline tests for the Google Search Console integration.
// Google is fully mocked (no network, no real Google account) and Prisma is an
// in-memory fake — this verifies our logic, NOT live Google behaviour.
//
//   node scripts/testSeoSearchConsole.js
const assert = require("assert");
const crypto = require("crypto");

process.env.GOOGLE_CLIENT_ID = "test-client-id.apps.googleusercontent.com";
process.env.GOOGLE_CLIENT_SECRET = "test-client-secret";
process.env.GOOGLE_REDIRECT_URI = "https://cloud.hatch2web.com/review-desk/api/search-console/callback";
process.env.GOOGLE_TOKEN_ENC_KEY = crypto.randomBytes(32).toString("base64");
process.env.JWT_SECRET = "test-jwt-secret";
process.env.CLIENT_URL = "http://localhost:5173";

const jwt = require("jsonwebtoken");
const gsc = require("../lib/googleSearchConsole");
const googleCrypto = require("../lib/googleCrypto");
const registerSearchConsole = require("../lib/seoSearchConsoleRoutes");
const { createOAuthCallbackHandler } = registerSearchConsole;
const { GSC_ERRORS } = require("../lib/seoSearchConsoleErrors");

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, error: err.stack ? err.stack.split("\n").slice(0, 2).join(" ") : err.message });
  }
}

// ── In-memory Prisma ───────────────────────────────────────────────────────
function makePrisma() {
  const projects = [
    { id: 30, name: "Acme Site", websiteUrl: "https://www.acme.com/", clientId: 3 },
    { id: 31, name: "Acme Blog", websiteUrl: "https://blog.acme.com/", clientId: 3 },
    { id: 40, name: "Other Co", websiteUrl: "https://other.io/", clientId: 4 },
  ];
  const conns = [];
  const grants = [];
  const accounts = [];
  let accountId = 0;
  let connId = 0;
  let grantId = 0;
  const byWhere = (rows, where) => rows.find((r) => Object.entries(where).every(([k, v]) => r[k] === v)) || null;
  let makeAccountsApi;
  const api = {
    _conns: conns,
    _grants: grants,
    _accounts: accounts,
    seoGoogleAccount: {
      // Minimal Prisma "where" support: equality, null, and { id: { not } }.
      _match(row, where = {}) {
        return Object.entries(where).every(([k, v]) => {
          if (v && typeof v === "object" && "not" in v) return row[k] !== v.not;
          return (row[k] ?? null) === v;
        });
      },
      findFirst: async ({ where, orderBy } = {}) => {
        const rows = accounts.filter((r) => makeAccountsApi._match(r, where));
        rows.sort((a, b) => (orderBy && orderBy.createdAt ? a.createdAt - b.createdAt : b.updatedAt - a.updatedAt));
        return rows.length ? { ...rows[0] } : null;
      },
      findMany: async ({ where } = {}) => accounts.filter((r) => makeAccountsApi._match(r, where)).map((a) => ({ ...a })),
      findUnique: async ({ where }) => { const r = accounts.find((x) => x.id === where.id); return r ? { ...r } : null; },
      create: async ({ data }) => {
        const row = { id: ++accountId, clientId: null, lastError: null, createdAt: new Date(), updatedAt: new Date(), ...data };
        accounts.push(row);
        return { ...row };
      },
      update: async ({ where, data }) => {
        const row = accounts.find((r) => r.id === where.id);
        if (!row) throw new Error("not found");
        Object.assign(row, data, { updatedAt: new Date() });
        return { ...row };
      },
      delete: async ({ where }) => {
        const i = accounts.findIndex((r) => r.id === where.id);
        if (i < 0) throw new Error("not found");
        conns.forEach((c) => { if (c.googleAccountRefId === where.id) c.googleAccountRefId = null; }); // onDelete: SetNull
        return accounts.splice(i, 1)[0];
      },
      deleteMany: async ({ where } = {}) => {
        const before = accounts.length;
        for (let i = accounts.length - 1; i >= 0; i--) {
          if (makeAccountsApi._match(accounts[i], where)) {
            const id = accounts[i].id;
            conns.forEach((c) => { if (c.googleAccountRefId === id) c.googleAccountRefId = null; });
            accounts.splice(i, 1);
          }
        }
        return { count: before - accounts.length };
      },
    },
    seoProject: { findUnique: async ({ where }) => byWhere(projects, where) },
    seoSearchConsoleConnection: {
      findUnique: async ({ where }) => byWhere(conns, where),
      update: async ({ where, data }) => {
        const row = byWhere(conns, where);
        if (!row) throw new Error("not found");
        Object.assign(row, data, { updatedAt: new Date() });
        return { ...row };
      },
      upsert: async ({ where, create, update }) => {
        const row = byWhere(conns, where);
        if (row) { Object.assign(row, update, { updatedAt: new Date() }); return { ...row }; }
        const created = {
          id: ++connId, propertyUrl: null, propertyType: null, propertyPermissionLevel: null, propertySelectedAt: null,
          lastError: null, createdAt: new Date(), updatedAt: new Date(), ...create,
        };
        conns.push(created);
        return { ...created };
      },
      delete: async ({ where }) => {
        const i = conns.findIndex((r) => r.id === where.id);
        if (i < 0) throw new Error("not found");
        return conns.splice(i, 1)[0];
      },
    },
    seoSearchConsoleOAuthGrant: {
      findUnique: async ({ where }) => byWhere(grants, where),
      create: async ({ data }) => { const g = { id: ++grantId, createdAt: new Date(), ...data }; grants.push(g); return g; },
      delete: async ({ where }) => {
        const i = grants.findIndex((r) => r.id === where.id);
        if (i < 0) throw new Error("not found");
        return grants.splice(i, 1)[0];
      },
      deleteMany: async ({ where }) => {
        const before = grants.length;
        for (let i = grants.length - 1; i >= 0; i--) if (grants[i].expiresAt < where.expiresAt.lt) grants.splice(i, 1);
        return { count: before - grants.length };
      },
    },
    projects,
  };
  makeAccountsApi = api.seoGoogleAccount;
  return api;
}

// user 1 manages client 3 (projects 30, 31); user 2 manages client 4 (project 40)
function makeScope(prisma) {
  const access = { 1: [3], 2: [4] };
  return async (user, projectId, expectedClientId = null) => {
    const p = prisma.projects.find((x) => x.id === projectId);
    if (!p) return null;
    if (expectedClientId != null && p.clientId !== expectedClientId) return null;
    return (access[user.id] || []).includes(p.clientId) ? p : null;
  };
}

function makeRouter() {
  const handlers = {};
  const reg = (m) => (path, fn) => { handlers[`${m} ${path}`] = fn; };
  return { handlers, get: reg("GET"), post: reg("POST"), put: reg("PUT"), patch: reg("PATCH"), delete: reg("DELETE") };
}

async function call(handler, { query = {}, body, user = { id: 1 } } = {}) {
  let status = 200;
  let json = null;
  let redirectTo = null;
  let html = null;
  const headers = {};
  const res = {
    status(s) { status = s; return this; },
    json(b) { json = b; return this; },
    redirect(u) { status = 302; redirectTo = u; return this; },
    set(k, v) { headers[k] = v; return this; },
    type() { return this; },
    send(b) { html = b; return this; },
  };
  await handler({ query, body, user }, res);
  return { status, body: json, redirectTo, headers, html };
}

// ── Mock Google ────────────────────────────────────────────────────────────
function jsonResponse(status, data, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k) => headers[k.toLowerCase()] ?? null },
    json: async () => data,
  };
}

function idToken(sub, email) {
  const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b({ alg: "RS256" })}.${b({ sub, email })}.sig`;
}

function makeGoogle() {
  const g = {
    calls: [],
    exchange: { access_token: "AT-1", refresh_token: "RT-1", expires_in: 3599, scope: `openid ${gsc.GSC_SCOPE} https://www.googleapis.com/auth/userinfo.email`, id_token: idToken("g-sub-1", "owner@acme.com") },
    refresh: { status: 200, data: { access_token: "AT-2", expires_in: 3599, scope: gsc.GSC_SCOPE } },
    sites: [
      { siteUrl: "sc-domain:acme.com", permissionLevel: "siteOwner" },
      { siteUrl: "https://www.acme.com/", permissionLevel: "siteFullUser" },
      { siteUrl: "https://unverified.acme.org/", permissionLevel: "siteUnverifiedUser" },
      { siteUrl: "https://someone-else.net/", permissionLevel: "siteRestrictedUser" },
    ],
    query: null, // (body, token) => response
    apiStatusQueue: [], // force statuses for next API calls
    network: false,
  };
  g.fetch = async (url, opts = {}) => {
    const u = String(url);
    const body = opts.body instanceof URLSearchParams ? Object.fromEntries(opts.body) : opts.body ? JSON.parse(opts.body) : null;
    g.calls.push({ url: u, method: opts.method || "GET", body, auth: opts.headers && opts.headers.Authorization });
    if (g.network) throw new TypeError("fetch failed");
    if (u === "https://oauth2.googleapis.com/token") {
      if (body.grant_type === "authorization_code") {
        if (body.code === "bad-code") return jsonResponse(400, { error: "invalid_grant" });
        return jsonResponse(200, g.exchange);
      }
      return jsonResponse(g.refresh.status, g.refresh.data);
    }
    if (u === "https://oauth2.googleapis.com/revoke") return jsonResponse(200, {});
    if (g.apiStatusQueue.length) {
      const [status, data, headers] = g.apiStatusQueue.shift();
      return jsonResponse(status, data, headers);
    }
    if (u === "https://www.googleapis.com/webmasters/v3/sites") return jsonResponse(200, { siteEntry: g.sites });
    if (u.includes("/searchAnalytics/query")) {
      const token = (opts.headers.Authorization || "").replace("Bearer ", "");
      return jsonResponse(200, g.query ? g.query(body, token) : {});
    }
    return jsonResponse(404, { error: { code: 404, message: "not mocked" } });
  };
  return g;
}

function setup() {
  const prisma = makePrisma();
  const getSeoScopedProject = makeScope(prisma);
  const router = makeRouter();
  registerSearchConsole(router, { prisma, getSeoScopedProject });
  const google = makeGoogle();
  gsc.setFetch(google.fetch);
  const h = router.handlers;
  const callback = createOAuthCallbackHandler({ prisma });
  const authorizeWebsite = registerSearchConsole.createWebsiteAuthorizeHandler({ prisma });
  return { prisma, h, google, callback, authorizeWebsite };
}

const P30 = { seoProjectId: "30", clientId: "3" };

// Runs start → callback → finalize for user 1 / project 30.
async function connect(ctx, { user = { id: 1 }, project = P30, mode } = {}) {
  const start = await call(ctx.h["GET /search-console/connect/start"], { query: { ...project, ...(mode ? { mode } : {}) }, user });
  assert.strictEqual(start.status, 200, JSON.stringify(start.body));
  const state = new URL(start.body.authorizeUrl).searchParams.get("state");
  const cb = await call(ctx.callback, { query: { code: "good-code", state } });
  const grant = new URL(cb.redirectTo).searchParams.get("gsc_grant");
  assert.ok(grant, `expected grant in ${cb.redirectTo}`);
  const fin = await call(ctx.h["POST /search-console/connect/finalize"], { body: { ...project, grant }, user });
  return { start, cb, grant, fin };
}

function noSecrets(obj) {
  const s = JSON.stringify(obj);
  for (const secret of ["AT-1", "AT-2", "RT-1", "test-client-secret", "access_token", "refresh", "Enc"]) {
    assert.ok(!s.includes(secret), `response leaked "${secret}": ${s.slice(0, 300)}`);
  }
}

(async () => {
  // ── Configuration ────────────────────────────────────────────────────────
  await test("status reports not connected and configured", async () => {
    const ctx = setup();
    const r = await call(ctx.h["GET /search-console/status"], { query: P30 });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.connected, false);
    assert.strictEqual(r.body.status, "not_connected");
    assert.strictEqual(r.body.configured, true);
    assert.deepStrictEqual(r.body.missingConfig, []);
  });

  await test("missing Google credentials → 503 GSC_NOT_CONFIGURED on start; status lists missing vars", async () => {
    const ctx = setup();
    const saved = process.env.GOOGLE_CLIENT_SECRET;
    delete process.env.GOOGLE_CLIENT_SECRET;
    try {
      const r = await call(ctx.h["GET /search-console/connect/start"], { query: P30 });
      assert.strictEqual(r.status, 503);
      assert.strictEqual(r.body.code, GSC_ERRORS.NOT_CONFIGURED);
      const s = await call(ctx.h["GET /search-console/status"], { query: P30 });
      assert.strictEqual(s.body.configured, false);
      assert.deepStrictEqual(s.body.missingConfig, ["GOOGLE_CLIENT_SECRET"]);
    } finally {
      process.env.GOOGLE_CLIENT_SECRET = saved;
    }
  });

  await test("invalid GOOGLE_TOKEN_ENC_KEY is reported as missing", async () => {
    const ctx = setup();
    const saved = process.env.GOOGLE_TOKEN_ENC_KEY;
    process.env.GOOGLE_TOKEN_ENC_KEY = Buffer.from("short").toString("base64");
    try {
      const s = await call(ctx.h["GET /search-console/status"], { query: P30 });
      assert.deepStrictEqual(s.body.missingConfig, ["GOOGLE_TOKEN_ENC_KEY"]);
    } finally {
      process.env.GOOGLE_TOKEN_ENC_KEY = saved;
    }
  });

  await test("GOOGLE_REDIRECT_URI with the wrong callback path is reported as a config problem", async () => {
    const ctx = setup();
    const saved = process.env.GOOGLE_REDIRECT_URI;
    try {
      for (const bad of [
        "https://cloud.hatch2web.com/review-desk/api/search-console/oauth/callback",
        "http://cloud.hatch2web.com/review-desk/api/search-console/callback",
        "cloud.hatch2web.com/review-desk/api/search-console/callback",
      ]) {
        process.env.GOOGLE_REDIRECT_URI = bad;
        const s = await call(ctx.h["GET /search-console/status"], { query: P30 });
        assert.strictEqual(s.body.configured, false, bad);
        assert.ok(s.body.missingConfig[0].startsWith("GOOGLE_REDIRECT_URI"), bad);
        const r = await call(ctx.h["GET /search-console/connect/start"], { query: P30 });
        assert.strictEqual(r.status, 503, bad);
      }
      for (const good of [
        "https://cloud.hatch2web.com/review-desk/api/search-console/callback",
        "https://cloud.hatch2web.com/review-desk/api/search-console/callback",
        "http://localhost:4000/api/search-console/callback",
      ]) {
        process.env.GOOGLE_REDIRECT_URI = good;
        const s = await call(ctx.h["GET /search-console/status"], { query: P30 });
        assert.strictEqual(s.body.configured, true, good);
      }
    } finally {
      process.env.GOOGLE_REDIRECT_URI = saved;
    }
  });

  await test("callback redirects back into the /review-desk frontend when GOOGLE_FRONTEND_URL is set", async () => {
    const ctx = setup();
    process.env.GOOGLE_FRONTEND_URL = "https://cloud.hatch2web.com/review-desk";
    try {
      const start = await call(ctx.h["GET /search-console/connect/start"], { query: P30 });
      const state = new URL(start.body.authorizeUrl).searchParams.get("state");
      const cb = await call(ctx.callback, { query: { error: "access_denied", state } });
      const u = new URL(cb.redirectTo);
      assert.strictEqual(u.origin + u.pathname, "https://cloud.hatch2web.com/review-desk/seo/clients/3/projects/30/search-console");
    } finally {
      delete process.env.GOOGLE_FRONTEND_URL;
    }
  });

  // ── OAuth start ─────────────────────────────────────────────────────────
  await test("start returns Google authorize URL with office scopes (manage + site verification), offline access and signed state", async () => {
    const ctx = setup();
    const r = await call(ctx.h["GET /search-console/connect/start"], { query: P30 });
    assert.strictEqual(r.status, 200);
    const url = new URL(r.body.authorizeUrl);
    assert.strictEqual(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
    assert.strictEqual(url.searchParams.get("client_id"), process.env.GOOGLE_CLIENT_ID);
    assert.strictEqual(url.searchParams.get("redirect_uri"), process.env.GOOGLE_REDIRECT_URI);
    assert.strictEqual(url.searchParams.get("access_type"), "offline");
    const scopes = url.searchParams.get("scope").split(" ");
    // Office account: add + verify websites from Review Desk (auto-setup).
    assert.ok(scopes.includes("https://www.googleapis.com/auth/webmasters"));
    assert.ok(scopes.includes("https://www.googleapis.com/auth/siteverification"));
    assert.ok(!r.body.authorizeUrl.includes("test-client-secret"), "client secret must never reach the frontend");
    const state = jwt.verify(url.searchParams.get("state"), process.env.JWT_SECRET);
    assert.strictEqual(state.userId, 1);
    assert.strictEqual(state.seoProjectId, 30);
    assert.strictEqual(state.clientId, 3);
  });

  await test("start enforces client/project ownership and required params", async () => {
    const ctx = setup();
    const other = await call(ctx.h["GET /search-console/connect/start"], { query: P30, user: { id: 2 } });
    assert.strictEqual(other.status, 404);
    const wrongClient = await call(ctx.h["GET /search-console/connect/start"], { query: { seoProjectId: "30", clientId: "4" } });
    assert.strictEqual(wrongClient.status, 404);
    const noClient = await call(ctx.h["GET /search-console/connect/start"], { query: { seoProjectId: "30" } });
    assert.strictEqual(noClient.status, 400);
    const bad = await call(ctx.h["GET /search-console/connect/start"], { query: { seoProjectId: "abc", clientId: "3" } });
    assert.strictEqual(bad.status, 400);
    const missing = await call(ctx.h["GET /search-console/connect/start"], { query: { seoProjectId: "999", clientId: "3" } });
    assert.strictEqual(missing.status, 404);
  });

  // ── OAuth callback ──────────────────────────────────────────────────────
  await test("callback: user cancel returns to the project page with gsc_error=access_denied", async () => {
    const ctx = setup();
    const start = await call(ctx.h["GET /search-console/connect/start"], { query: P30 });
    const state = new URL(start.body.authorizeUrl).searchParams.get("state");
    const cb = await call(ctx.callback, { query: { error: "access_denied", state } });
    assert.strictEqual(cb.status, 302);
    const u = new URL(cb.redirectTo);
    assert.strictEqual(u.origin, "http://localhost:5173");
    assert.strictEqual(u.pathname, "/seo/clients/3/projects/30/search-console");
    assert.strictEqual(u.searchParams.get("gsc_error"), "access_denied");
    assert.strictEqual(ctx.prisma._grants.length, 0);
  });

  await test("callback: forged / expired state is rejected and never exchanges a code", async () => {
    const ctx = setup();
    const forged = jwt.sign({ purpose: "gsc_oauth", seoProjectId: 30, clientId: 3, userId: 1 }, "wrong-secret");
    const cb = await call(ctx.callback, { query: { code: "good-code", state: forged } });
    assert.strictEqual(new URL(cb.redirectTo).searchParams.get("gsc_error"), "state_invalid");
    assert.strictEqual(new URL(cb.redirectTo).pathname, "/seo/clients");
    const expired = jwt.sign({ purpose: "gsc_oauth", seoProjectId: 30, clientId: 3, userId: 1 }, process.env.JWT_SECRET, { expiresIn: -10 });
    const cb2 = await call(ctx.callback, { query: { code: "good-code", state: expired } });
    assert.strictEqual(new URL(cb2.redirectTo).searchParams.get("gsc_error"), "state_invalid");
    const otherPurpose = jwt.sign({ id: 1, role: "admin" }, process.env.JWT_SECRET); // e.g. a login JWT
    const cb3 = await call(ctx.callback, { query: { code: "good-code", state: otherPurpose } });
    assert.strictEqual(new URL(cb3.redirectTo).searchParams.get("gsc_error"), "state_invalid");
    assert.ok(!ctx.google.calls.some((c) => c.url.includes("oauth2.googleapis.com/token")));
  });

  await test("callback: success stores an encrypted single-use grant and redirects with an opaque id only", async () => {
    const ctx2 = setup();
    const start = await call(ctx2.h["GET /search-console/connect/start"], { query: P30 });
    const state = new URL(start.body.authorizeUrl).searchParams.get("state");
    const r = await call(ctx2.callback, { query: { code: "good-code", state } });
    assert.strictEqual(r.status, 302);
    assert.strictEqual(r.headers["Referrer-Policy"], "no-referrer");
    assert.ok(!r.redirectTo.includes("AT-1") && !r.redirectTo.includes("RT-1"), "no token in redirect URL");
    const stored = ctx2.prisma._grants[0];
    assert.ok(stored);
    assert.notStrictEqual(stored.accessTokenEnc, "AT-1");
    assert.strictEqual(googleCrypto.decrypt(stored.accessTokenEnc), "AT-1");
    assert.strictEqual(googleCrypto.decrypt(stored.refreshTokenEnc), "RT-1");
    const raw = new URL(r.redirectTo).searchParams.get("gsc_grant");
    assert.notStrictEqual(stored.tokenHash, raw, "only the hash is stored");
    const exchange = ctx2.google.calls.find((c) => c.url === "https://oauth2.googleapis.com/token");
    assert.strictEqual(exchange.body.client_secret, "test-client-secret", "secret used server-side only");
  });

  await test("callback: token without Search Console scope → insufficient_scope, no grant", async () => {
    const ctx = setup();
    ctx.google.exchange = { ...ctx.google.exchange, scope: "openid email" };
    const start = await call(ctx.h["GET /search-console/connect/start"], { query: P30 });
    const state = new URL(start.body.authorizeUrl).searchParams.get("state");
    const r = await call(ctx.callback, { query: { code: "good-code", state } });
    assert.strictEqual(new URL(r.redirectTo).searchParams.get("gsc_error"), "insufficient_scope");
    assert.strictEqual(ctx.prisma._grants.length, 0);
  });

  await test("callback: code exchange failure → oauth_failed", async () => {
    const ctx = setup();
    const start = await call(ctx.h["GET /search-console/connect/start"], { query: P30 });
    const state = new URL(start.body.authorizeUrl).searchParams.get("state");
    const r = await call(ctx.callback, { query: { code: "bad-code", state } });
    assert.strictEqual(new URL(r.redirectTo).searchParams.get("gsc_error"), "oauth_failed");
  });

  // ── Finalize ────────────────────────────────────────────────────────────
  await test("finalize connects the project and never returns tokens", async () => {
    const ctx = setup();
    const { fin } = await connect(ctx);
    assert.strictEqual(fin.status, 200, JSON.stringify(fin.body));
    assert.strictEqual(fin.body.connected, true);
    assert.strictEqual(fin.body.account.email, "owner@acme.com");
    assert.strictEqual(fin.body.property, null);
    noSecrets(fin.body);
    assert.strictEqual(ctx.prisma._grants.length, 0, "grant consumed");
    assert.strictEqual(ctx.prisma._conns.length, 0, "no tokens stored per project");
    assert.strictEqual(ctx.prisma._accounts.length, 1, "one shared office account");
    const row = ctx.prisma._accounts[0];
    assert.strictEqual(googleCrypto.decrypt(row.accessTokenEnc), "AT-1");
    assert.strictEqual(googleCrypto.decrypt(row.refreshTokenEnc), "RT-1");
  });

  await test("finalize: grant redeemed by another user is rejected and burned", async () => {
    const ctx = setup();
    const start = await call(ctx.h["GET /search-console/connect/start"], { query: P30 });
    const state = new URL(start.body.authorizeUrl).searchParams.get("state");
    const cb = await call(ctx.callback, { query: { code: "good-code", state } });
    const grant = new URL(cb.redirectTo).searchParams.get("gsc_grant");
    // Pretend user 2 also manages client 3 for this check: use a scope that lets them see the project.
    const router = makeRouter();
    registerSearchConsole(router, { prisma: ctx.prisma, getSeoScopedProject: async () => ctx.prisma.projects[0] });
    const r = await call(router.handlers["POST /search-console/connect/finalize"], { body: { ...P30, grant }, user: { id: 2 } });
    assert.strictEqual(r.status, 403);
    assert.strictEqual(r.body.code, GSC_ERRORS.GRANT_MISMATCH);
    assert.strictEqual(ctx.prisma._grants.length, 0, "grant burned");
    assert.strictEqual(ctx.prisma._conns.length, 0, "nothing connected");
    assert.strictEqual(ctx.prisma._accounts.length, 0, "no account saved");
  });

  await test("finalize: grant for project 30 cannot connect project 31", async () => {
    const ctx = setup();
    const start = await call(ctx.h["GET /search-console/connect/start"], { query: P30 });
    const state = new URL(start.body.authorizeUrl).searchParams.get("state");
    const cb = await call(ctx.callback, { query: { code: "good-code", state } });
    const grant = new URL(cb.redirectTo).searchParams.get("gsc_grant");
    const r = await call(ctx.h["POST /search-console/connect/finalize"], { body: { seoProjectId: "31", clientId: "3", grant } });
    assert.strictEqual(r.status, 403);
    assert.strictEqual(r.body.code, GSC_ERRORS.GRANT_MISMATCH);
  });

  await test("finalize: reused / unknown / expired grant → 400 GSC_GRANT_INVALID", async () => {
    const ctx = setup();
    const { grant } = await connect(ctx);
    const again = await call(ctx.h["POST /search-console/connect/finalize"], { body: { ...P30, grant } });
    assert.strictEqual(again.status, 400);
    assert.strictEqual(again.body.code, GSC_ERRORS.GRANT_INVALID);
    const unknown = await call(ctx.h["POST /search-console/connect/finalize"], { body: { ...P30, grant: "nope" } });
    assert.strictEqual(unknown.status, 400);
    const start = await call(ctx.h["GET /search-console/connect/start"], { query: { ...P30, mode: "reconnect" } });
    const state = new URL(start.body.authorizeUrl).searchParams.get("state");
    const cb = await call(ctx.callback, { query: { code: "good-code", state } });
    const g2 = new URL(cb.redirectTo).searchParams.get("gsc_grant");
    ctx.prisma._grants[0].expiresAt = new Date(Date.now() - 1000);
    const expired = await call(ctx.h["POST /search-console/connect/finalize"], { body: { ...P30, grant: g2 } });
    assert.strictEqual(expired.status, 400);
    assert.strictEqual(ctx.prisma._grants.length, 0);
  });

  // ── Properties ──────────────────────────────────────────────────────────
  await test("properties lists ONLY properties of this project's website — never other clients'", async () => {
    const ctx = setup();
    await connect(ctx);
    const r = await call(ctx.h["GET /search-console/properties"], { query: P30 });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    const urls = r.body.properties.map((p) => p.siteUrl);
    assert.deepStrictEqual(urls, ["sc-domain:acme.com", "https://www.acme.com/"], "best match first");
    assert.ok(!urls.includes("https://someone-else.net/"), "unrelated client property hidden");
    assert.ok(!urls.includes("https://unverified.acme.org/"));
    assert.strictEqual(r.body.properties[0].recommended, true);
    assert.strictEqual(r.body.properties[0].type, "DOMAIN");
    assert.strictEqual(r.body.selectedSiteUrl, null);
    assert.strictEqual(ctx.prisma._conns.length, 0, "listing never selects a property");
    noSecrets(r.body);
  });

  await test("properties before connecting → 409 GSC_NOT_CONNECTED", async () => {
    const ctx = setup();
    const r = await call(ctx.h["GET /search-console/properties"], { query: P30 });
    assert.strictEqual(r.status, 409);
    assert.strictEqual(r.body.code, GSC_ERRORS.NOT_CONNECTED);
  });

  await test("property selection validates access with Google before saving", async () => {
    const ctx = setup();
    await connect(ctx);
    const put = ctx.h["PUT /search-console/property"];
    const notListed = await call(put, { body: { ...P30, siteUrl: "https://not-mine.com/" } });
    assert.strictEqual(notListed.status, 400);
    assert.strictEqual(notListed.body.code, GSC_ERRORS.PROPERTY_INVALID);
    const foreign = await call(put, { body: { ...P30, siteUrl: "https://unverified.acme.org/" } });
    assert.strictEqual(foreign.status, 400, "other website refused before any Google call");
    ctx.google.sites.push({ siteUrl: "http://www.acme.com/", permissionLevel: "siteUnverifiedUser" });
    const unverified = await call(put, { body: { ...P30, siteUrl: "http://www.acme.com/" } });
    assert.strictEqual(unverified.status, 403);
    assert.strictEqual(unverified.body.code, GSC_ERRORS.PROPERTY_INVALID);
    const empty = await call(put, { body: { ...P30, siteUrl: "" } });
    assert.strictEqual(empty.status, 400);
    assert.strictEqual(empty.body.code, GSC_ERRORS.PROPERTY_REQUIRED);
    assert.strictEqual(ctx.prisma._conns.length, 0);
    const ok = await call(put, { body: { ...P30, siteUrl: "sc-domain:acme.com" } });
    assert.strictEqual(ok.status, 200);
    assert.strictEqual(ok.body.property.siteUrl, "sc-domain:acme.com");
    assert.strictEqual(ok.body.property.type, "DOMAIN");
    assert.strictEqual(ok.body.property.permissionLevel, "siteOwner");
    assert.strictEqual(ctx.prisma._conns[0].propertyUrl, "sc-domain:acme.com");
  });

  // ── Performance ─────────────────────────────────────────────────────────
  async function connectedWithProperty() {
    const ctx = setup();
    await connect(ctx);
    await call(ctx.h["PUT /search-console/property"], { body: { ...P30, siteUrl: "https://www.acme.com/" } });
    return ctx;
  }

  await test("performance without a saved property resolves it automatically from the website URL", async () => {
    const ctx = setup();
    await connect(ctx);
    const r = await call(ctx.h["GET /search-console/performance"], { query: P30 });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    assert.strictEqual(r.body.property.siteUrl, "sc-domain:acme.com");
    assert.strictEqual(r.body.scope.pageFilter, null, "Domain property of the site = whole website");
    assert.strictEqual(ctx.prisma._conns[0].propertyUrl, "sc-domain:acme.com");
  });

  await test("performance returns real Google metrics with filters passed through", async () => {
    const ctx = await connectedWithProperty();
    ctx.google.query = (body) => (body.dimensions
      ? { rows: [
        { keys: ["acme widgets"], clicks: 40, impressions: 1000, ctr: 0.04, position: 3.456 },
        { keys: ["buy widgets"], clicks: 2, impressions: 300, ctr: 0.006666, position: 11.04 },
      ], responseAggregationType: "byProperty" }
      : { rows: [{ clicks: 42, impressions: 1300, ctr: 0.0323, position: 5.2 }], responseAggregationType: "byProperty" });
    const r = await call(ctx.h["GET /search-console/performance"], {
      query: { ...P30, ...gsc.defaultRange(), dimension: "query", country: "IND", device: "mobile", rowLimit: "50" },
    });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    assert.strictEqual(r.body.source, "google_search_console");
    assert.deepStrictEqual(r.body.totals, { clicks: 42, impressions: 1300, ctr: 0.0323, position: 5.2 });
    assert.strictEqual(r.body.rows[0].key, "acme widgets");
    assert.strictEqual(r.body.rows[0].position, 3.5);
    assert.strictEqual(r.body.rows[1].ctr, 0.0067);
    assert.strictEqual(r.body.hasData, true);
    assert.ok(/not the live Google SERP rank/.test(r.body.metricNotes.position));
    const queries = ctx.google.calls.filter((c) => c.url.includes("searchAnalytics"));
    assert.strictEqual(queries.length, 2);
    assert.ok(queries[0].url.includes(encodeURIComponent("https://www.acme.com/")));
    const rowsCall = queries.find((c) => c.body.dimensions);
    assert.deepStrictEqual(rowsCall.body.dimensions, ["query"]);
    assert.strictEqual(rowsCall.body.rowLimit, 50);
    assert.deepStrictEqual(rowsCall.body.dimensionFilterGroups[0].filters, [
      { dimension: "country", operator: "equals", expression: "ind" },
      { dimension: "device", operator: "equals", expression: "MOBILE" },
    ]);
    noSecrets(r.body);
  });

  await test("performance: page / device / country / date dimensions are accepted", async () => {
    const ctx = await connectedWithProperty();
    ctx.google.query = () => ({});
    for (const dimension of ["page", "device", "country", "date", "none"]) {
      const r = await call(ctx.h["GET /search-console/performance"], { query: { ...P30, dimension } });
      assert.strictEqual(r.status, 200, `${dimension}: ${JSON.stringify(r.body)}`);
      assert.strictEqual(r.body.dimension, dimension);
    }
  });

  await test("performance: empty Search Console data → hasData false, no fabricated numbers", async () => {
    const ctx = await connectedWithProperty();
    ctx.google.query = () => ({ responseAggregationType: "byProperty" });
    const r = await call(ctx.h["GET /search-console/performance"], { query: P30 });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.hasData, false);
    assert.strictEqual(r.body.totals, null);
    assert.deepStrictEqual(r.body.rows, []);
  });

  await test("performance: invalid params rejected before any Google call", async () => {
    const ctx = await connectedWithProperty();
    const before = ctx.google.calls.length;
    const cases = [
      [{ startDate: "2026-13-01", endDate: "2026-08-01" }, GSC_ERRORS.INVALID_DATE_RANGE],
      [{ startDate: "2026-08-10", endDate: "2026-08-01" }, GSC_ERRORS.INVALID_DATE_RANGE],
      [{ startDate: "2020-01-01", endDate: "2020-02-01" }, GSC_ERRORS.INVALID_DATE_RANGE],
      [{ endDate: "2099-01-01", startDate: "2026-08-01" }, GSC_ERRORS.INVALID_DATE_RANGE],
      [{ dimension: "keyword" }, GSC_ERRORS.INVALID_PARAMS],
      [{ device: "watch" }, GSC_ERRORS.INVALID_PARAMS],
      [{ country: "india" }, GSC_ERRORS.INVALID_PARAMS],
      [{ rowLimit: "5000" }, GSC_ERRORS.INVALID_PARAMS],
    ];
    for (const [q, code] of cases) {
      const r = await call(ctx.h["GET /search-console/performance"], { query: { ...P30, ...q } });
      assert.strictEqual(r.status, 400, JSON.stringify(q));
      assert.strictEqual(r.body.code, code, JSON.stringify(q));
    }
    assert.strictEqual(ctx.google.calls.length, before);
  });

  // ── Token refresh ───────────────────────────────────────────────────────
  await test("expired access token is refreshed, persisted encrypted and used", async () => {
    const ctx = await connectedWithProperty();
    ctx.prisma._accounts[0].accessExpiresAt = new Date(Date.now() - 1000);
    let usedToken = null;
    ctx.google.query = (_b, token) => { usedToken = token; return {}; };
    const r = await call(ctx.h["GET /search-console/performance"], { query: P30 });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    assert.strictEqual(usedToken, "AT-2");
    const row = ctx.prisma._accounts[0];
    assert.strictEqual(googleCrypto.decrypt(row.accessTokenEnc), "AT-2");
    assert.strictEqual(googleCrypto.decrypt(row.refreshTokenEnc), "RT-1", "refresh token kept when Google doesn't rotate it");
    assert.ok(new Date(row.accessExpiresAt) > new Date());
  });

  await test("revoked refresh token → 409 GSC_RECONNECT_REQUIRED and status needs_reconnect", async () => {
    const ctx = await connectedWithProperty();
    ctx.prisma._accounts[0].accessExpiresAt = new Date(Date.now() - 1000);
    ctx.google.refresh = { status: 400, data: { error: "invalid_grant" } };
    const r = await call(ctx.h["GET /search-console/performance"], { query: P30 });
    assert.strictEqual(r.status, 409);
    assert.strictEqual(r.body.code, GSC_ERRORS.RECONNECT_REQUIRED);
    const s = await call(ctx.h["GET /search-console/status"], { query: P30 });
    assert.strictEqual(s.body.status, "needs_reconnect");
    assert.strictEqual(s.body.connected, false);
    const again = await call(ctx.h["GET /search-console/properties"], { query: P30 });
    assert.strictEqual(again.body.code, GSC_ERRORS.RECONNECT_REQUIRED);
  });

  await test("Google 401 on an API call → one forced refresh and a successful retry", async () => {
    const ctx = await connectedWithProperty();
    ctx.google.apiStatusQueue.push([401, { error: { code: 401, status: "UNAUTHENTICATED" } }]);
    const r = await call(ctx.h["GET /search-console/properties"], { query: P30 });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    assert.ok(ctx.google.calls.some((c) => c.url.endsWith("/token") && c.body.grant_type === "refresh_token"));
  });

  // ── Google error mapping ────────────────────────────────────────────────
  await test("rate limits map to 429 GSC_RATE_LIMITED (429 and 403 quota reasons)", async () => {
    const ctx = await connectedWithProperty();
    ctx.google.apiStatusQueue.push([429, { error: { code: 429, status: "RESOURCE_EXHAUSTED" } }, { "retry-after": "30" }]);
    const a = await call(ctx.h["GET /search-console/properties"], { query: P30 });
    assert.strictEqual(a.status, 429);
    assert.strictEqual(a.body.code, GSC_ERRORS.RATE_LIMITED);
    assert.strictEqual(a.body.retryAfter, "30");
    ctx.google.apiStatusQueue.push([403, { error: { code: 403, errors: [{ reason: "quotaExceeded" }] } }]);
    const b = await call(ctx.h["GET /search-console/properties"], { query: P30 });
    assert.strictEqual(b.status, 429);
  });

  await test("lost access to the saved property → switches to the next property of the same website", async () => {
    const ctx = await connectedWithProperty(); // saved: https://www.acme.com/
    ctx.google.apiStatusQueue.push([403, { error: { code: 403, message: "User does not have sufficient permission for site" } }]);
    ctx.google.apiStatusQueue.push([403, { error: { code: 403, message: "User does not have sufficient permission for site" } }]);
    const r = await call(ctx.h["POST /search-console/run"], { body: P30 });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    assert.strictEqual(r.body.performance.property.siteUrl, "sc-domain:acme.com");
    assert.strictEqual(ctx.prisma._conns[0].propertyUrl, "sc-domain:acme.com");
  });

  await test("lost access and no other property for the website → 403 with clear guidance, no data", async () => {
    const ctx = await connectedWithProperty();
    ctx.google.sites = ctx.google.sites.filter((x) => x.siteUrl !== "sc-domain:acme.com");
    ctx.google.apiStatusQueue.push([403, { error: { code: 403, message: "User does not have sufficient permission for site" } }]);
    ctx.google.apiStatusQueue.push([403, { error: { code: 403, message: "User does not have sufficient permission for site" } }]);
    const r = await call(ctx.h["POST /search-console/run"], { body: P30 });
    assert.strictEqual(r.status, 403);
    assert.strictEqual(r.body.code, GSC_ERRORS.PROPERTY_ACCESS_DENIED);
    assert.ok(r.body.error.includes("owner@acme.com"));
    assert.ok(!r.body.performance && !r.body.rows, "no data returned");
    assert.ok(ctx.prisma._conns[0].lastError);
  });

  await test("insufficient scope from Google → 403 GSC_INSUFFICIENT_SCOPE and status updated", async () => {
    const ctx = await connectedWithProperty();
    ctx.google.apiStatusQueue.push([403, { error: { code: 403, errors: [{ reason: "insufficientPermissions" }] } }]);
    const r = await call(ctx.h["GET /search-console/properties"], { query: P30 });
    assert.strictEqual(r.status, 403);
    assert.strictEqual(r.body.code, GSC_ERRORS.INSUFFICIENT_SCOPE);
    assert.strictEqual(ctx.prisma._accounts[0].connectionStatus, "insufficient_scope");
  });

  await test("Google 5xx → 502 GSC_UPSTREAM_ERROR; network failure → 502 GSC_UNREACHABLE", async () => {
    const ctx = await connectedWithProperty();
    ctx.google.apiStatusQueue.push([500, { error: { code: 500 } }]);
    const a = await call(ctx.h["GET /search-console/properties"], { query: P30 });
    assert.strictEqual(a.status, 502);
    assert.strictEqual(a.body.code, GSC_ERRORS.UPSTREAM_ERROR);
    ctx.google.network = true;
    const b = await call(ctx.h["GET /search-console/properties"], { query: P30 });
    assert.strictEqual(b.status, 502);
    assert.strictEqual(b.body.code, GSC_ERRORS.UNREACHABLE);
  });

  // ── Isolation ───────────────────────────────────────────────────────────
  await test("client/project isolation: other admin and sibling project see nothing", async () => {
    const ctx = await connectedWithProperty();
    for (const key of ["GET /search-console/status", "GET /search-console/properties", "GET /search-console/performance", "DELETE /search-console/connection"]) {
      const r = await call(ctx.h[key], { query: P30, user: { id: 2 } });
      assert.strictEqual(r.status, 404, `${key} for user 2`);
    }
    const put = await call(ctx.h["PUT /search-console/property"], { body: { ...P30, siteUrl: "sc-domain:acme.com" }, user: { id: 2 } });
    assert.strictEqual(put.status, 404);
    // Right admin, wrong client id for the project
    const mismatch = await call(ctx.h["GET /search-console/status"], { query: { seoProjectId: "30", clientId: "4" } });
    assert.strictEqual(mismatch.status, 404);
    // Sibling project shares the office account but NOT project 30's property
    const sibling = await call(ctx.h["GET /search-console/status"], { query: { seoProjectId: "31", clientId: "3" } });
    assert.strictEqual(sibling.body.connected, true);
    assert.strictEqual(sibling.body.property, null);
    // blog.acme.com resolves to the Domain property, filtered to blog.acme.com pages only
    const siblingPerf = await call(ctx.h["GET /search-console/performance"], { query: { seoProjectId: "31", clientId: "3" } });
    assert.strictEqual(siblingPerf.body.property.siteUrl, "sc-domain:acme.com");
    assert.ok(siblingPerf.body.scope.pageFilter.includes("blog"), "scoped to the subdomain");
    assert.strictEqual(ctx.prisma._conns[0].propertyUrl, "https://www.acme.com/", "unchanged by other user");
  });

  await test("selected property is saved with both clientId and projectId", async () => {
    const ctx = await connectedWithProperty();
    const row = ctx.prisma._conns[0];
    assert.strictEqual(row.seoProjectId, 30);
    assert.strictEqual(row.clientId, 3);
    assert.strictEqual(row.propertyUrl, "https://www.acme.com/");
    const s = await call(ctx.h["GET /search-console/status"], { query: P30 });
    assert.strictEqual(s.body.property.clientId, 3);
    assert.strictEqual(s.body.property.seoProjectId, 30);
  });

  await test("a property row whose stored clientId no longer matches the project is never served", async () => {
    const ctx = await connectedWithProperty();
    ctx.prisma._conns[0].clientId = 4; // e.g. row tampered with / project re-parented
    const s = await call(ctx.h["GET /search-console/status"], { query: P30 });
    assert.strictEqual(s.body.connected, true, "office account itself is still fine");
    assert.strictEqual(s.body.property, null, "other client's property never shown");
    const before = ctx.google.calls.filter((c) => c.url.includes("searchAnalytics")).length;
    const props = await call(ctx.h["GET /search-console/properties"], { query: P30 });
    assert.strictEqual(props.body.selectedSiteUrl, null);
    assert.strictEqual(ctx.google.calls.filter((c) => c.url.includes("searchAnalytics")).length, before, "foreign row never queried");
    // Running resolves a fresh property for THIS client and overwrites the foreign row
    const perf = await call(ctx.h["GET /search-console/performance"], { query: P30 });
    assert.strictEqual(perf.status, 200);
    assert.strictEqual(ctx.prisma._conns[0].clientId, 3);
    // Selecting again for the right client overwrites the row.
    const put = await call(ctx.h["PUT /search-console/property"], { body: { ...P30, siteUrl: "sc-domain:acme.com" } });
    assert.strictEqual(put.status, 200);
    assert.strictEqual(ctx.prisma._conns[0].clientId, 3);
    assert.strictEqual(ctx.prisma._conns.length, 1);
  });

  await test("account with no properties → empty list with emptyReason no_properties", async () => {
    const ctx = setup();
    ctx.google.sites = [];
    await connect(ctx);
    const r = await call(ctx.h["GET /search-console/properties"], { query: P30 });
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(r.body.properties, []);
    assert.strictEqual(r.body.totalProperties, 0);
    assert.strictEqual(r.body.emptyReason, "no_properties");
  });

  await test("website listed only as unverified → run explains how to get access, no data", async () => {
    const ctx = setup();
    ctx.google.sites = [{ siteUrl: "https://acme.com/", permissionLevel: "siteUnverifiedUser" }, { siteUrl: "https://someone-else.net/", permissionLevel: "siteOwner" }];
    await connect(ctx);
    const props = await call(ctx.h["GET /search-console/properties"], { query: P30 });
    assert.strictEqual(props.body.emptyReason, "no_verified_properties");
    assert.deepStrictEqual(props.body.properties, [], "unrelated someone-else.net never offered");
    const r = await call(ctx.h["POST /search-console/run"], { body: P30 });
    assert.strictEqual(r.status, 403);
    assert.strictEqual(r.body.code, GSC_ERRORS.PROPERTY_ACCESS_DENIED);
    assert.ok(r.body.error.includes("Users and permissions"));
    assert.ok(!ctx.google.calls.some((c) => c.url.includes("searchAnalytics")), "no query sent");
  });

  await test("saved property later removed from the Google account is flagged, not silently kept as valid", async () => {
    const ctx = await connectedWithProperty();
    ctx.google.sites = ctx.google.sites.filter((x) => x.siteUrl !== "https://www.acme.com/");
    const r = await call(ctx.h["GET /search-console/properties"], { query: P30 });
    assert.strictEqual(r.body.selectedSiteUrl, "https://www.acme.com/");
    assert.strictEqual(r.body.selectedPropertyAccessible, false);
  });

  await test("each project keeps its own property (same client, two projects)", async () => {
    const ctx = await connectedWithProperty();
    const P31 = { seoProjectId: "31", clientId: "3" };
    await call(ctx.h["PUT /search-console/property"], { body: { ...P31, siteUrl: "sc-domain:acme.com" } });
    const a = await call(ctx.h["GET /search-console/status"], { query: P30 });
    const b = await call(ctx.h["GET /search-console/status"], { query: P31 });
    assert.strictEqual(a.body.property.siteUrl, "https://www.acme.com/");
    assert.strictEqual(b.body.property.siteUrl, "sc-domain:acme.com");
    let used = null;
    ctx.google.query = () => ({});
    await call(ctx.h["GET /search-console/performance"], { query: P31 });
    used = ctx.google.calls.filter((c) => c.url.includes("searchAnalytics")).pop().url;
    assert.ok(used.includes(encodeURIComponent("sc-domain:acme.com")), used);
  });

  await test("no client website is hardcoded in Search Console code", () => {
    const fs = require("fs");
    const path = require("path");
    for (const f of ["../lib/googleSearchConsole.js", "../lib/seoSearchConsoleRoutes.js", "../routes/searchConsoleOAuth.js"]) {
      const src = fs.readFileSync(path.join(__dirname, f), "utf8");
      assert.ok(!/fixmypc/i.test(src), f);
    }
  });

  // ── Reconnect / disconnect ──────────────────────────────────────────────
  await test("reconnecting the same Google account keeps properties; changing account keeps them but re-validates access", async () => {
    const ctx = await connectedWithProperty();
    await connect(ctx, { mode: "reconnect" });
    assert.strictEqual(ctx.prisma._accounts.length, 1);
    assert.strictEqual(ctx.prisma._conns[0].propertyUrl, "https://www.acme.com/");

    ctx.google.exchange = { ...ctx.google.exchange, id_token: idToken("g-sub-2", "office@agency.com"), refresh_token: "RT-9" };
    const { fin } = await connect(ctx, { mode: "change" });
    assert.strictEqual(fin.body.account.email, "office@agency.com");
    assert.strictEqual(ctx.prisma._accounts.length, 1, "only one office account kept");
    assert.strictEqual(googleCrypto.decrypt(ctx.prisma._accounts[0].refreshTokenEnc), "RT-9");
    assert.ok(ctx.google.calls.some((c) => c.url.endsWith("/revoke") && c.body.token === "RT-1"), "old account revoked");
    assert.strictEqual(fin.body.property.siteUrl, "https://www.acme.com/", "project property kept");

    // New account has no access to the saved property → clear message, no data
    ctx.google.sites = [{ siteUrl: "https://someone-else.net/", permissionLevel: "siteOwner" }];
    const denied = await call(ctx.h["POST /search-console/run"], { body: P30 });
    assert.strictEqual(denied.status, 403);
    assert.strictEqual(denied.body.code, GSC_ERRORS.PROPERTY_ACCESS_DENIED);
    assert.ok(denied.body.error.includes("office@agency.com") && denied.body.error.includes("https://www.acme.com/"), denied.body.error);

    // Access granted → works and the row now records the new account
    ctx.google.sites = [{ siteUrl: "https://www.acme.com/", permissionLevel: "siteFullUser" }];
    ctx.google.query = () => ({ rows: [{ keys: ["x"], clicks: 1, impressions: 2, ctr: 0.5, position: 3 }] });
    const ok = await call(ctx.h["POST /search-console/run"], { body: P30 });
    assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
    assert.strictEqual(ok.body.state, "ok");
    assert.strictEqual(ctx.prisma._conns[0].googleAccountId, "g-sub-2");
  });

  await test("disconnecting the office account revokes it; project properties are kept for reconnect", async () => {
    const ctx = await connectedWithProperty();
    const r = await call(ctx.h["DELETE /search-console/connection"], { query: P30 });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.disconnected, true);
    assert.strictEqual(r.body.revoked, true);
    assert.strictEqual(r.body.connected, false);
    assert.strictEqual(ctx.prisma._accounts.length, 0);
    assert.strictEqual(ctx.prisma._conns[0].propertyUrl, "https://www.acme.com/");
    const revoke = ctx.google.calls.find((c) => c.url.endsWith("/revoke"));
    assert.strictEqual(revoke.body.token, "RT-1");
    const again = await call(ctx.h["DELETE /search-console/connection"], { query: P30 });
    assert.strictEqual(again.status, 200);
  });

  // ── One-time office account + Run Search Console ────────────────────────
  const oauthExchanges = (ctx) => ctx.google.calls.filter((c) => c.url.endsWith("/token") && c.body && c.body.grant_type === "authorization_code").length;
  const tokenRefreshes = (ctx) => ctx.google.calls.filter((c) => c.url.endsWith("/token") && c.body && c.body.grant_type === "refresh_token").length;

  await test("run before any authorization → 409 GSC_NOT_CONNECTED (UI shows Connect)", async () => {
    const ctx = setup();
    const r = await call(ctx.h["POST /search-console/run"], { body: P30 });
    assert.strictEqual(r.status, 409);
    assert.strictEqual(r.body.code, GSC_ERRORS.NOT_CONNECTED);
    assert.strictEqual(ctx.google.calls.length, 0);
  });

  await test("connect/start does NOT start OAuth again while a valid account is saved (any project)", async () => {
    const ctx = setup();
    await connect(ctx);
    for (const q of [P30, { seoProjectId: "31", clientId: "3" }]) {
      const r = await call(ctx.h["GET /search-console/connect/start"], { query: q });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.body.alreadyConnected, true);
      assert.strictEqual(r.body.authorizeUrl, null);
      noSecrets(r.body);
    }
    const explicit = await call(ctx.h["GET /search-console/connect/start"], { query: { ...P30, mode: "change" } });
    assert.ok(explicit.body.authorizeUrl.startsWith("https://accounts.google.com/"), "explicit change still allowed");
  });

  await test("full flow: authorize once → Project A → Project B (other client) → refresh & run again, no second login", async () => {
    const ctx = setup();
    ctx.google.sites.push({ siteUrl: "https://other.io/", permissionLevel: "siteOwner" });
    ctx.google.query = (body) => ({ rows: [{ keys: [body.dimensions ? "kw" : undefined], clicks: 10, impressions: 100, ctr: 0.1, position: 4.2 }] });

    // First-time office authorization (started from project 30)
    const { fin } = await connect(ctx);
    assert.strictEqual(fin.body.connected, true);
    assert.strictEqual(oauthExchanges(ctx), 1);

    // Project A: resolved automatically from its website — no manual selection
    const a1 = await call(ctx.h["POST /search-console/run"], { body: P30 });
    assert.strictEqual(a1.status, 200, JSON.stringify(a1.body));
    assert.strictEqual(a1.body.state, "ok");
    assert.strictEqual(a1.body.autoSelected, true);
    noSecrets(a1.body);
    const a2 = await call(ctx.h["POST /search-console/run"], { body: P30 });
    assert.strictEqual(a2.body.autoSelected, false, "saved property reused");
    assert.strictEqual(a2.body.state, "ok");
    assert.strictEqual(a2.body.performance.property.siteUrl, "sc-domain:acme.com");
    assert.strictEqual(a2.body.performance.totals.clicks, 10);
    noSecrets(a2.body);

    // Project B belongs to client 4 and is run by user 2 — same office account,
    // exactly one matching property → auto-selected, no Google login.
    const P40 = { seoProjectId: "40", clientId: "4" };
    const b1 = await call(ctx.h["POST /search-console/run"], { body: P40, user: { id: 2 } });
    assert.strictEqual(b1.status, 200, JSON.stringify(b1.body));
    assert.strictEqual(b1.body.state, "ok");
    assert.strictEqual(b1.body.autoSelected, true);
    assert.strictEqual(b1.body.performance.property.siteUrl, "https://other.io/");
    const q = ctx.google.calls.filter((c) => c.url.includes("searchAnalytics")).pop();
    assert.ok(q.url.includes(encodeURIComponent("https://other.io/")), "project B queried its own property");

    // "Refresh the page" = new requests, same saved account → still no OAuth
    const a3 = await call(ctx.h["POST /search-console/run"], { body: P30 });
    const b2 = await call(ctx.h["POST /search-console/run"], { body: P40, user: { id: 2 } });
    assert.strictEqual(a3.body.state, "ok");
    assert.strictEqual(b2.body.state, "ok");
    assert.strictEqual(oauthExchanges(ctx), 1, "Google login happened exactly once");
    assert.strictEqual(ctx.prisma._accounts.length, 1, "one saved Google authorization");
    assert.strictEqual(ctx.prisma._conns.length, 2, "one property row per project");
    assert.strictEqual(ctx.prisma._conns.find((c) => c.seoProjectId === 30).propertyUrl, "sc-domain:acme.com");
    assert.strictEqual(ctx.prisma._conns.find((c) => c.seoProjectId === 40).propertyUrl, "https://other.io/");
    for (const c of ctx.prisma._conns) assert.ok(!c.accessTokenEnc && !c.refreshTokenEnc, "no tokens on project rows");
  });

  await test("expired access token is refreshed silently from the saved refresh token during run", async () => {
    const ctx = await connectedWithProperty();
    ctx.prisma._accounts[0].accessExpiresAt = new Date(Date.now() - 1000);
    let used = null;
    ctx.google.query = (_b, token) => { used = token; return {}; };
    const r = await call(ctx.h["POST /search-console/run"], { body: P30 });
    assert.strictEqual(r.body.state, "ok");
    assert.strictEqual(used, "AT-2");
    assert.strictEqual(tokenRefreshes(ctx), 1);
    assert.strictEqual(oauthExchanges(ctx), 1, "no new login");
    // Second run reuses the fresh access token — no extra refresh
    await call(ctx.h["POST /search-console/run"], { body: P30 });
    assert.strictEqual(tokenRefreshes(ctx), 1);
  });

  await test("revoked refresh token during run → GSC_RECONNECT_REQUIRED; Connect is then allowed again", async () => {
    const ctx = await connectedWithProperty();
    ctx.prisma._accounts[0].accessExpiresAt = new Date(Date.now() - 1000);
    ctx.google.refresh = { status: 400, data: { error: "invalid_grant" } };
    const r = await call(ctx.h["POST /search-console/run"], { body: P30 });
    assert.strictEqual(r.status, 409);
    assert.strictEqual(r.body.code, GSC_ERRORS.RECONNECT_REQUIRED);
    const s = await call(ctx.h["GET /search-console/status"], { query: { seoProjectId: "31", clientId: "3" } });
    assert.strictEqual(s.body.status, "needs_reconnect", "every project sees the reconnect state");
    const start = await call(ctx.h["GET /search-console/connect/start"], { query: P30 });
    assert.ok(start.body.authorizeUrl, "reconnect allowed when the saved token is invalid");
    // Reconnect restores everything, property kept
    ctx.google.refresh = { status: 200, data: { access_token: "AT-2", expires_in: 3599, scope: gsc.GSC_SCOPE } };
    const { fin } = await connect(ctx, { mode: "reconnect" });
    assert.strictEqual(fin.body.connected, true);
    assert.strictEqual(fin.body.property.siteUrl, "https://www.acme.com/");
    const ok = await call(ctx.h["POST /search-console/run"], { body: P30 });
    assert.strictEqual(ok.body.state, "ok");
  });

  await test("website with no accessible property → 404 guidance; other clients' properties never used", async () => {
    const ctx = setup();
    ctx.google.sites = [{ siteUrl: "https://someone-else.net/", permissionLevel: "siteOwner" }];
    await connect(ctx);
    const r = await call(ctx.h["POST /search-console/run"], { body: P30 });
    assert.strictEqual(r.status, 404);
    assert.strictEqual(r.body.code, GSC_ERRORS.PROPERTY_NOT_FOUND);
    assert.ok(r.body.error.includes("acme.com") && r.body.error.includes("owner@acme.com"), r.body.error);
    assert.strictEqual(r.body.authorizeWebsite, true, "UI offers the Authorize website workflow");
    assert.strictEqual(r.body.website, "acme.com");
    assert.strictEqual(ctx.prisma._conns.length, 0, "nothing saved");
    assert.ok(!ctx.google.calls.some((c) => c.url.includes("searchAnalytics")), "no data fetched, no fake data");
  });

  await test("run: isolation and input validation", async () => {
    const ctx = await connectedWithProperty();
    const other = await call(ctx.h["POST /search-console/run"], { body: P30, user: { id: 2 } });
    assert.strictEqual(other.status, 404, "user 2 cannot run client 3's project");
    const wrongClient = await call(ctx.h["POST /search-console/run"], { body: { seoProjectId: "30", clientId: "4" } });
    assert.strictEqual(wrongClient.status, 404);
    const sib = await call(ctx.h["POST /search-console/run"], { body: { seoProjectId: "31", clientId: "3" } });
    // blog.acme.com is covered only by the Domain property → auto-selected for 31 itself
    assert.strictEqual(sib.body.state, "ok");
    assert.strictEqual(sib.body.performance.property.siteUrl, "sc-domain:acme.com");
    assert.strictEqual(ctx.prisma._conns.find((c) => c.seoProjectId === 30).propertyUrl, "https://www.acme.com/", "project 30 untouched");
    assert.strictEqual(ctx.prisma._conns.find((c) => c.seoProjectId === 31).propertyUrl, "sc-domain:acme.com");
    const before = ctx.google.calls.length;
    const bad = await call(ctx.h["POST /search-console/run"], { body: { ...P30, startDate: "2026-99-01" } });
    assert.strictEqual(bad.status, 400);
    assert.strictEqual(ctx.google.calls.length, before, "validated before any Google call");
  });

  // ── One-time SERVER-SIDE setup (scripts/connectSearchConsole.js) ────────
  const { buildSetupAuthorizeUrl } = registerSearchConsole;
  async function serverSetup(ctx, code = "good-code") {
    const url = new URL(buildSetupAuthorizeUrl());
    const state = url.searchParams.get("state");
    return { url, cb: await call(ctx.callback, { query: { code, state } }) };
  }

  await test("setup link uses the ReviewDesk callback, offline access and a signed setup state", async () => {
    const url = new URL(buildSetupAuthorizeUrl());
    assert.strictEqual(url.searchParams.get("redirect_uri"), "https://cloud.hatch2web.com/review-desk/api/search-console/callback");
    assert.strictEqual(url.searchParams.get("access_type"), "offline");
    assert.ok(url.searchParams.get("prompt").includes("consent"), "consent → Google always returns a refresh token");
    assert.ok(!url.toString().includes("promodash"));
    assert.ok(!url.toString().includes("test-client-secret"));
    const st = jwt.verify(url.searchParams.get("state"), process.env.JWT_SECRET);
    assert.strictEqual(st.purpose, "gsc_setup");
  });

  await test("setup callback saves the office account (encrypted) — Run works with NO page login", async () => {
    const ctx = setup();
    ctx.google.query = () => ({ rows: [{ keys: ["kw"], clicks: 5, impressions: 50, ctr: 0.1, position: 3.3 }] });
    const before = await call(ctx.h["POST /search-console/run"], { body: P30 });
    assert.strictEqual(before.body.code, GSC_ERRORS.NOT_CONNECTED);
    assert.ok(before.body.error.includes("connectSearchConsole.js"), "tells the developer what to run");

    const { cb } = await serverSetup(ctx);
    assert.strictEqual(cb.status, 200);
    assert.ok(cb.html.includes("Google Search Console connected") && cb.html.includes("owner@acme.com"));
    for (const secret of ["AT-1", "RT-1", "test-client-secret"]) assert.ok(!cb.html.includes(secret), `page leaked ${secret}`);
    assert.strictEqual(ctx.prisma._grants.length, 0, "no grant / finalize needed");
    assert.strictEqual(ctx.prisma._accounts.length, 1);
    assert.strictEqual(googleCrypto.decrypt(ctx.prisma._accounts[0].refreshTokenEnc), "RT-1");
    assert.notStrictEqual(ctx.prisma._accounts[0].refreshTokenEnc, "RT-1", "stored encrypted");

    const s = await call(ctx.h["GET /search-console/status"], { query: P30 });
    assert.strictEqual(s.body.connected, true);
    const run2 = await call(ctx.h["POST /search-console/run"], { body: P30 });
    assert.strictEqual(run2.body.state, "ok");
    assert.strictEqual(run2.body.performance.totals.clicks, 5);
    const exchanges = ctx.google.calls.filter((c) => c.body && c.body.grant_type === "authorization_code").length;
    assert.strictEqual(exchanges, 1, "Google login only during the one-time setup");
  });

  await test("setup callback: cancel / missing scope / forged state save nothing", async () => {
    const ctx = setup();
    const url = new URL(buildSetupAuthorizeUrl());
    const state = url.searchParams.get("state");
    const cancel = await call(ctx.callback, { query: { error: "access_denied", state } });
    assert.strictEqual(cancel.status, 400);
    ctx.google.exchange = { ...ctx.google.exchange, scope: "openid email" };
    const noScope = await call(ctx.callback, { query: { code: "good-code", state } });
    assert.strictEqual(noScope.status, 400);
    assert.ok(noScope.html.includes("not granted"));
    const forged = jwt.sign({ purpose: "gsc_setup" }, "wrong-secret");
    const f = await call(ctx.callback, { query: { code: "good-code", state: forged } });
    assert.strictEqual(f.status, 302, "forged state is not treated as setup");
    assert.ok(f.redirectTo.includes("gsc_error=state_invalid"));
    assert.strictEqual(ctx.prisma._accounts.length, 0);
  });

  await test("running setup again: same account keeps properties; bad code shows an error page", async () => {
    const ctx = await connectedWithProperty();
    const again = await serverSetup(ctx);
    assert.strictEqual(again.cb.status, 200);
    assert.strictEqual(ctx.prisma._accounts.length, 1);
    assert.strictEqual(ctx.prisma._conns[0].propertyUrl, "https://www.acme.com/");
    const bad = await serverSetup(ctx, "bad-code");
    assert.strictEqual(bad.cb.status, 409);
    assert.ok(bad.cb.html.includes("Could not complete"));
    assert.strictEqual(ctx.prisma._accounts[0].connectionStatus, "connected", "existing account untouched by a failed setup");
  });

  // ── Automatic website → property matching ───────────────────────────────
  await test("PUT property refuses a property of another website (client isolation)", async () => {
    const ctx = setup();
    await connect(ctx);
    const r = await call(ctx.h["PUT /search-console/property"], { body: { ...P30, siteUrl: "https://someone-else.net/" } });
    assert.strictEqual(r.status, 400);
    assert.strictEqual(r.body.code, GSC_ERRORS.PROPERTY_INVALID);
    assert.strictEqual(ctx.prisma._conns.length, 0);
  });

  await test("a saved property that no longer matches the website (URL edited) is re-resolved, never queried", async () => {
    const ctx = await connectedWithProperty();
    ctx.prisma._conns[0].propertyUrl = "https://someone-else.net/"; // legacy / wrong mapping
    const r = await call(ctx.h["POST /search-console/run"], { body: P30 });
    assert.strictEqual(r.body.state, "ok");
    assert.strictEqual(r.body.performance.property.siteUrl, "sc-domain:acme.com");
    assert.ok(!ctx.google.calls.some((c) => c.url.includes(encodeURIComponent("https://someone-else.net/")) && c.url.includes("searchAnalytics")));
  });

  await test("broader property → Google query carries a page filter for the project's own URLs", async () => {
    const ctx = setup();
    await connect(ctx);
    const r = await call(ctx.h["POST /search-console/run"], { body: { seoProjectId: "31", clientId: "3" } }); // blog.acme.com
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    const q = ctx.google.calls.filter((c) => c.url.includes("searchAnalytics"));
    assert.ok(q.length >= 1);
    for (const c of q) {
      const f = c.body.dimensionFilterGroups[0].filters.find((x) => x.dimension === "page" && x.operator === "includingRegex");
      assert.ok(f, "page scope filter present on every query");
      const re = new RegExp(f.expression);
      assert.ok(re.test("https://blog.acme.com/post") && !re.test("https://www.acme.com/") && !re.test("https://shop.acme.com/"));
    }
  });

  await test("user filters are kept together with the page scope filter", async () => {
    const ctx = setup();
    await connect(ctx);
    await call(ctx.h["POST /search-console/run"], { body: { seoProjectId: "31", clientId: "3", device: "MOBILE", country: "ind" } });
    const c = ctx.google.calls.filter((x) => x.url.includes("searchAnalytics")).pop();
    const dims = c.body.dimensionFilterGroups[0].filters.map((f) => f.dimension).sort();
    assert.deepStrictEqual(dims, ["country", "device", "page"]);
  });

  await test("website URL matching: Domain > exact URL-prefix > www/http variant; narrower/foreign never used", async () => {
    const cov = (p, w) => gsc.propertyCoverage(p, w);
    assert.strictEqual(cov("sc-domain:acme.com", "https://www.acme.com").tier, 1);
    assert.strictEqual(cov("https://acme.com/", "https://acme.com").tier, 2);
    assert.strictEqual(cov("https://www.acme.com/", "https://acme.com").tier, 3);
    assert.strictEqual(cov("https://acme.com/shop/", "https://acme.com"), null, "narrower property = incomplete data");
    assert.strictEqual(cov("sc-domain:acme.com", "https://evilacme.com"), null);
    assert.strictEqual(cov("https://acme.com.evil.io/", "https://acme.com"), null);
    const r = gsc.resolvePropertyForWebsite([
      { siteUrl: "http://acme.com/", hasDataAccess: true },
      { siteUrl: "https://www.acme.com/", hasDataAccess: true },
      { siteUrl: "https://other.io/", hasDataAccess: true },
    ], "https://acme.com");
    assert.strictEqual(r.best.siteUrl, "https://www.acme.com/");
    assert.deepStrictEqual(r.related.map((x) => x.siteUrl), ["https://www.acme.com/", "http://acme.com/"]);
  });

  await test("project without a website URL → clear GSC_WEBSITE_REQUIRED error", async () => {
    const ctx = setup();
    await connect(ctx);
    ctx.prisma.projects.find((p) => p.id === 30).websiteUrl = null;
    const r = await call(ctx.h["POST /search-console/run"], { body: P30 });
    assert.strictEqual(r.status, 400);
    assert.strictEqual(r.body.code, GSC_ERRORS.WEBSITE_REQUIRED);
  });

  // ── Client website authorization (evrepaircentre.ie scenario) ───────────
  // Office account has NO access to the client's site; the website owner
  // authorizes Review Desk with their own Google account via a shared link.
  function addEvProject(ctx) {
    ctx.prisma.projects.push({ id: 50, name: "EV Repair Centre", websiteUrl: "https://evrepaircentre.ie/", clientId: 3 });
    return { seoProjectId: "50", clientId: "3" };
  }
  const EV_OWNER = () => ({
    access_token: "EV-AT", refresh_token: "EV-RT", expires_in: 3599,
    scope: `openid ${gsc.GSC_SCOPE} https://www.googleapis.com/auth/userinfo.email`,
    id_token: idToken("ev-owner-sub", "owner@evrepaircentre.ie"),
  });
  // Google returns different site lists per access token.
  function sitesByToken(ctx, map) {
    const orig = ctx.google.fetch;
    ctx.google.sitesFor = map;
    gsc.setFetch(async (url, opts = {}) => {
      const auth = opts.headers && opts.headers.Authorization;
      if (String(url).endsWith("/sites") && auth) {
        const token = auth.replace("Bearer ", "");
        const list = map[token];
        if (list) {
          ctx.google.calls.push({ url: String(url), method: "GET", auth });
          return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ siteEntry: list }), text: async () => JSON.stringify({ siteEntry: list }) };
        }
      }
      return orig(url, opts);
    });
  }
  async function followInvite(ctx, inviteUrl, { exchange } = {}) {
    const t = new URL(inviteUrl).searchParams.get("t");
    const go = await call(ctx.authorizeWebsite, { query: { t } });
    assert.strictEqual(go.status, 302, JSON.stringify(go));
    const google = new URL(go.redirectTo);
    assert.strictEqual(google.origin + google.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
    if (exchange) ctx.google.exchange = exchange;
    return call(ctx.callback, { query: { code: "good-code", state: google.searchParams.get("state") } });
  }

  await test("evrepaircentre.ie: no office access → error offers Authorize website (no data, no fake data)", async () => {
    const ctx = setup();
    const EV = addEvProject(ctx);
    await connect(ctx);
    const r = await call(ctx.h["POST /search-console/run"], { body: EV });
    assert.strictEqual(r.status, 404);
    assert.strictEqual(r.body.code, GSC_ERRORS.PROPERTY_NOT_FOUND);
    assert.strictEqual(r.body.authorizeWebsite, true);
    assert.strictEqual(r.body.website, "evrepaircentre.ie");
    assert.ok(r.body.error.includes("owner@acme.com"));
    assert.ok(!ctx.google.calls.some((c) => c.url.includes("searchAnalytics")));
  });

  await test("evrepaircentre.ie: owner authorizes via link → property auto-matched → Run returns real data", async () => {
    const ctx = setup();
    const EV = addEvProject(ctx);
    await connect(ctx); // office account owner@acme.com: no EV access
    sitesByToken(ctx, { "EV-AT": [{ siteUrl: "sc-domain:evrepaircentre.ie", permissionLevel: "siteOwner" }, { siteUrl: "https://other-owned.ie/", permissionLevel: "siteOwner" }] });
    const link = await call(ctx.h["POST /search-console/website-authorization"], { body: EV });
    assert.strictEqual(link.status, 200, JSON.stringify(link.body));
    assert.ok(link.body.url.startsWith("https://cloud.hatch2web.com/review-desk/api/search-console/authorize-website?t="), link.body.url);
    assert.strictEqual(link.body.website, "evrepaircentre.ie");
    noSecrets(link.body);

    const cb = await followInvite(ctx, link.body.url, { exchange: EV_OWNER() });
    assert.strictEqual(cb.status, 200, cb.html);
    assert.ok(cb.html.includes("Search Console connected for evrepaircentre.ie"));
    for (const secret of ["EV-AT", "EV-RT", "test-client-secret"]) assert.ok(!cb.html.includes(secret));

    const acct = ctx.prisma._accounts.find((a) => a.clientId === 3);
    assert.ok(acct, "website authorization saved for client 3");
    assert.strictEqual(acct.googleAccountEmail, "owner@evrepaircentre.ie");
    assert.strictEqual(googleCrypto.decrypt(acct.refreshTokenEnc), "EV-RT");
    assert.ok(ctx.prisma._accounts.some((a) => a.clientId == null), "office account untouched");
    const evLink = ctx.prisma._conns.find((c) => c.seoProjectId === 50);
    assert.strictEqual(evLink.propertyUrl, "sc-domain:evrepaircentre.ie");
    assert.strictEqual(evLink.googleAccountRefId, acct.id);

    let usedToken = null;
    ctx.google.query = (_b, token) => { usedToken = token; return { rows: [{ keys: ["ev repair dublin"], clicks: 12, impressions: 340, ctr: 0.035, position: 6.1 }] }; };
    const run = await call(ctx.h["POST /search-console/run"], { body: EV });
    assert.strictEqual(run.status, 200, JSON.stringify(run.body));
    assert.strictEqual(run.body.performance.property.siteUrl, "sc-domain:evrepaircentre.ie");
    assert.strictEqual(run.body.performance.totals.clicks, 12);
    assert.strictEqual(usedToken, "EV-AT", "queried with the owner's authorization");
    assert.strictEqual(run.body.status.property.viaWebsiteAuthorization, true);
    assert.deepStrictEqual(run.body.status.websiteAuthorizations.map((a) => a.email), ["owner@evrepaircentre.ie"]);
    noSecrets(run.body);

    // Existing project of the same client still uses the office account
    let officeToken = null;
    ctx.google.query = (_b, token) => { officeToken = token; return {}; };
    const acme = await call(ctx.h["POST /search-console/run"], { body: P30 });
    assert.strictEqual(acme.body.state, "ok");
    assert.strictEqual(acme.body.performance.property.siteUrl, "sc-domain:acme.com");
    assert.strictEqual(officeToken, "AT-1");
  });

  await test("website authorization is never used for another client's projects", async () => {
    const ctx = setup();
    const EV = addEvProject(ctx);
    await connect(ctx);
    sitesByToken(ctx, { "EV-AT": [{ siteUrl: "sc-domain:evrepaircentre.ie", permissionLevel: "siteOwner" }, { siteUrl: "https://other.io/", permissionLevel: "siteOwner" }] });
    ctx.google.sites = ctx.google.sites.filter((x) => x.siteUrl !== "https://other.io/"); // office has no other.io
    const link = await call(ctx.h["POST /search-console/website-authorization"], { body: EV });
    await followInvite(ctx, link.body.url, { exchange: EV_OWNER() });
    // Client 4's project other.io: EV owner's account can see other.io, but belongs to client 3
    const r = await call(ctx.h["POST /search-console/run"], { body: { seoProjectId: "40", clientId: "4" }, user: { id: 2 } });
    assert.strictEqual(r.status, 404, "client 3's authorization not used for client 4");
    assert.strictEqual(r.body.authorizeWebsite, true);
    // Client 4 admin cannot generate a link for client 3's project
    const foreign = await call(ctx.h["POST /search-console/website-authorization"], { body: EV, user: { id: 2 } });
    assert.strictEqual(foreign.status, 404);
  });

  await test("owner account WITHOUT access to the website → nothing saved, token revoked, clear page", async () => {
    const ctx = setup();
    const EV = addEvProject(ctx);
    await connect(ctx);
    sitesByToken(ctx, { "EV-AT": [{ siteUrl: "https://unrelated.ie/", permissionLevel: "siteOwner" }] });
    const link = await call(ctx.h["POST /search-console/website-authorization"], { body: EV });
    const cb = await followInvite(ctx, link.body.url, { exchange: EV_OWNER() });
    assert.strictEqual(cb.status, 403);
    assert.ok(cb.html.includes("No Search Console access to evrepaircentre.ie"));
    assert.ok(!ctx.prisma._accounts.some((a) => a.clientId === 3), "nothing stored");
    assert.ok(ctx.google.calls.some((c) => c.url.endsWith("/revoke") && c.body.token === "EV-RT"), "token revoked");
    // unverified listing → specific message
    sitesByToken(ctx, { "EV-AT": [{ siteUrl: "https://evrepaircentre.ie/", permissionLevel: "siteUnverifiedUser" }] });
    const cb2 = await followInvite(ctx, link.body.url, { exchange: EV_OWNER() });
    assert.strictEqual(cb2.status, 403);
    assert.ok(cb2.html.includes("not a verified user"));
  });

  await test("authorization link: tampered/expired/foreign-project links rejected; cancel saves nothing", async () => {
    const ctx = setup();
    const EV = addEvProject(ctx);
    const bad = await call(ctx.authorizeWebsite, { query: { t: "nope" } });
    assert.strictEqual(bad.status, 400);
    const forged = jwt.sign({ purpose: "gsc_site_invite", seoProjectId: 50, clientId: 3 }, "wrong-secret");
    assert.strictEqual((await call(ctx.authorizeWebsite, { query: { t: forged } })).status, 400);
    const expired = jwt.sign({ purpose: "gsc_site_invite", seoProjectId: 50, clientId: 3 }, process.env.JWT_SECRET, { expiresIn: -10 });
    assert.strictEqual((await call(ctx.authorizeWebsite, { query: { t: expired } })).status, 400);
    const wrongClient = jwt.sign({ purpose: "gsc_site_invite", seoProjectId: 50, clientId: 4 }, process.env.JWT_SECRET);
    assert.strictEqual((await call(ctx.authorizeWebsite, { query: { t: wrongClient } })).status, 404);
    const setupState = jwt.sign({ purpose: "gsc_setup" }, process.env.JWT_SECRET);
    assert.strictEqual((await call(ctx.authorizeWebsite, { query: { t: setupState } })).status, 400, "other purposes not accepted");
    const link = await call(ctx.h["POST /search-console/website-authorization"], { body: EV });
    const go = await call(ctx.authorizeWebsite, { query: { t: new URL(link.body.url).searchParams.get("t") } });
    const state = new URL(go.redirectTo).searchParams.get("state");
    const cancel = await call(ctx.callback, { query: { error: "access_denied", state } });
    assert.strictEqual(cancel.status, 400);
    assert.strictEqual(ctx.prisma._accounts.length, 0);
  });

  await test("website authorization works even before the office account is set up", async () => {
    const ctx = setup();
    const EV = addEvProject(ctx);
    const before = await call(ctx.h["POST /search-console/run"], { body: EV });
    assert.strictEqual(before.body.code, GSC_ERRORS.NOT_CONNECTED);
    assert.strictEqual(before.body.authorizeWebsite, true);
    sitesByToken(ctx, { "EV-AT": [{ siteUrl: "https://evrepaircentre.ie/", permissionLevel: "siteFullUser" }] });
    const link = await call(ctx.h["POST /search-console/website-authorization"], { body: EV });
    const cb = await followInvite(ctx, link.body.url, { exchange: EV_OWNER() });
    assert.strictEqual(cb.status, 200);
    ctx.google.query = () => ({});
    const run = await call(ctx.h["POST /search-console/run"], { body: EV });
    assert.strictEqual(run.body.state, "ok");
    assert.strictEqual(run.body.performance.property.siteUrl, "https://evrepaircentre.ie/");
  });

  await test("revoked website authorization → falls back / guidance; removing it is scoped to the client", async () => {
    const ctx = setup();
    const EV = addEvProject(ctx);
    await connect(ctx);
    sitesByToken(ctx, { "EV-AT": [{ siteUrl: "sc-domain:evrepaircentre.ie", permissionLevel: "siteOwner" }] });
    const link = await call(ctx.h["POST /search-console/website-authorization"], { body: EV });
    await followInvite(ctx, link.body.url, { exchange: EV_OWNER() });
    const acct = ctx.prisma._accounts.find((a) => a.clientId === 3);
    // Owner revokes Review Desk in their Google account
    acct.accessExpiresAt = new Date(Date.now() - 1000);
    ctx.google.refresh = { status: 400, data: { error: "invalid_grant" } };
    const r = await call(ctx.h["POST /search-console/run"], { body: EV });
    assert.ok([403, 404].includes(r.status), JSON.stringify(r.body));
    assert.strictEqual(r.body.authorizeWebsite, true, "re-authorize offered");
    assert.strictEqual(ctx.prisma._accounts.find((a) => a.id === acct.id).connectionStatus, "needs_reconnect");
    // Other client cannot remove it; own client can
    const foreignDel = await call(ctx.h["DELETE /search-console/website-authorization"], { body: { seoProjectId: "40", clientId: "4", authorizationId: acct.id }, user: { id: 2 } });
    assert.strictEqual(foreignDel.status, 404);
    const del = await call(ctx.h["DELETE /search-console/website-authorization"], { body: { ...EV, authorizationId: acct.id } });
    assert.strictEqual(del.status, 200);
    assert.ok(!ctx.prisma._accounts.some((a) => a.id === acct.id));
    assert.strictEqual(ctx.prisma._conns.find((c) => c.seoProjectId === 50).googleAccountRefId, null, "link detached (SetNull)");
    assert.ok(ctx.prisma._accounts.some((a) => a.clientId == null), "office account kept");
  });

  // ── Helpers ─────────────────────────────────────────────────────────────
  await test("property ↔ website matching handles domain, www and subdomains", () => {
    assert.strictEqual(gsc.propertyMatchesWebsite("sc-domain:acme.com", "https://blog.acme.com/x"), true);
    assert.strictEqual(gsc.propertyMatchesWebsite("sc-domain:acme.com", "https://notacme.com"), false);
    assert.strictEqual(gsc.propertyMatchesWebsite("https://acme.com/", "https://www.acme.com"), true);
    assert.strictEqual(gsc.propertyMatchesWebsite("http://www.acme.com/", "acme.com"), true);
    assert.strictEqual(gsc.propertyMatchesWebsite("https://shop.acme.com/", "https://acme.com"), false);
  });

  await test("default range ends 2 days ago and spans 28 days", () => {
    const r = gsc.defaultRange(new Date("2026-09-22T10:00:00Z"));
    assert.deepStrictEqual(r, { startDate: "2026-08-24", endDate: "2026-09-20" });
  });

  await test("existing SEO route modules still register alongside Search Console", () => {
    const all = makeRouter();
    const prisma = makePrisma();
    const scope = makeScope(prisma);
    require("../lib/seoContentRoutes")(all, { prisma, getSeoScopedProject: scope });
    require("../lib/seoTechnicalRoutes")(all, { prisma, getSeoScopedProject: scope });
    require("../lib/seoAnalyticsRoutes")(all, { prisma, getSeoScopedProject: scope });
    registerSearchConsole(all, { prisma, getSeoScopedProject: scope });
    for (const key of [
      "GET /content/summary", "GET /technical/summary", "GET /analytics/overview", "GET /analytics/keywords",
      "GET /search-console/connect/start", "POST /search-console/connect/finalize", "GET /search-console/status",
      "DELETE /search-console/connection", "GET /search-console/properties", "PUT /search-console/property",
      "GET /search-console/performance", "POST /search-console/run",
      "POST /search-console/website-authorization", "DELETE /search-console/website-authorization",
    ]) {
      assert.ok(all.handlers[key], key);
    }
  });

  for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.ok ? "" : ` — ${r.error}`}`);
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})();
