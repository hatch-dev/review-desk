// API: role permissions and cross-client data isolation.
// Fixtures (prisma/seed.js): project 1 / campaign 1 / promotions 1-2 belong to
// client@cognesense.com; marketing@northstar.example only has project 2.
const { test, describe, before } = require("node:test");
const assert = require("node:assert/strict");
const { api, login, assertServerUp } = require("../helpers/api");

before(assertServerUp);

describe("authentication required", () => {
  for (const path of ["/api/projects", "/api/campaigns", "/api/promotions", "/api/comments?promotionId=1", "/api/versions?promotionId=1", "/api/super-admin/admins", "/api/clients"]) {
    test(`GET ${path} without a token → 401`, async () => {
      assert.equal((await api("GET", path)).status, 401);
    });
  }
});

describe("role guards", () => {
  test("client cannot reach admin / super-admin endpoints", async () => {
    const token = await login("client");
    assert.equal((await api("GET", "/api/super-admin/admins", { token })).status, 403);
    assert.equal((await api("GET", "/api/clients", { token })).status, 403);
    assert.equal((await api("POST", "/api/projects", { token, body: { name: "x", clientId: 1 } })).status, 403);
    assert.equal((await api("POST", "/api/campaigns", { token, body: { name: "x", projectId: 1 } })).status, 403);
    assert.equal((await api("DELETE", "/api/promotions/1", { token })).status, 403);
  });

  test("admin cannot reach super-admin endpoints", async () => {
    const token = await login("admin");
    assert.equal((await api("GET", "/api/super-admin/admins", { token })).status, 403);
  });

  test("super admin can list admins", async () => {
    const token = await login("superAdmin");
    const r = await api("GET", "/api/super-admin/admins", { token });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.body));
    for (const a of r.body) assert.ok(!("password" in a), "admin list must not expose password hashes");
  });
});

describe("cross-client data isolation", () => {
  test("a client only sees their own projects, campaigns and promotions", async () => {
    const token = await login("otherClient");
    const projects = (await api("GET", "/api/projects", { token })).body;
    assert.ok(Array.isArray(projects));
    assert.ok(!projects.some((p) => p.id === 1), "must not see project 1");
    const campaigns = (await api("GET", "/api/campaigns", { token })).body;
    assert.ok(!campaigns.some((c) => c.projectId === 1), "must not see project 1 campaigns");
    const promos = (await api("GET", "/api/promotions", { token })).body;
    assert.ok(!promos.some((p) => p.projectId === 1), "must not see project 1 promotions");
  });

  test("a client cannot open another client's promotion by id", async () => {
    const token = await login("otherClient");
    assert.equal((await api("GET", "/api/promotions/1", { token })).status, 403);
  });

  test("REGRESSION: a client cannot read another client's comments or versions by id", async () => {
    const token = await login("otherClient");
    assert.equal((await api("GET", "/api/comments?promotionId=1", { token })).status, 403);
    assert.equal((await api("GET", "/api/versions?promotionId=1", { token })).status, 403);
  });

  test("REGRESSION: a client cannot post a comment on another client's promotion", async () => {
    const token = await login("otherClient");
    const r = await api("POST", "/api/comments", { token, body: { promotionId: 1, body: "cross-tenant" } });
    assert.equal(r.status, 403);
  });

  test("the owning client can still read comments and versions of their promotion", async () => {
    const token = await login("client");
    const c = await api("GET", "/api/comments?promotionId=1", { token });
    assert.equal(c.status, 200);
    assert.ok(Array.isArray(c.body));
    const v = await api("GET", "/api/versions?promotionId=1", { token });
    assert.equal(v.status, 200);
    assert.ok(Array.isArray(v.body));
  });

  test("non-numeric promotionId → 400 (not a 500)", async () => {
    const token = await login("client");
    assert.equal((await api("GET", "/api/comments?promotionId=abc", { token })).status, 400);
    assert.equal((await api("GET", "/api/versions?promotionId=abc", { token })).status, 400);
  });
});
