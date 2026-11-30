// API: authentication (login, session, token validation).
const { test, describe, before } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const { api, login, ACCOUNTS, assertServerUp } = require("../helpers/api");

before(assertServerUp);

describe("POST /api/auth/login", () => {
  test("valid credentials → 200 with token + session, no password in response", async () => {
    const r = await api("POST", "/api/auth/login", { body: ACCOUNTS.superAdmin });
    assert.equal(r.status, 200);
    assert.ok(r.body.token);
    assert.equal(r.body.session.role, "super_admin");
    assert.equal(r.body.session.email, ACCOUNTS.superAdmin.email);
    assert.ok(!JSON.stringify(r.body).includes(ACCOUNTS.superAdmin.password));
    assert.ok(!("password" in r.body.session));
  });

  test("e-mail is trimmed and case-insensitive", async () => {
    const r = await api("POST", "/api/auth/login", { body: { email: "  SuperAdmin@RD.local ", password: ACCOUNTS.superAdmin.password } });
    assert.equal(r.status, 200);
  });

  test("wrong password and unknown e-mail give the same 401 (no user enumeration)", async () => {
    const wrong = await api("POST", "/api/auth/login", { body: { email: ACCOUNTS.admin.email, password: "nope" } });
    const unknown = await api("POST", "/api/auth/login", { body: { email: "nobody@example.com", password: "nope" } });
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(wrong.body.error, unknown.body.error);
  });

  test("missing fields → 400", async () => {
    for (const body of [{}, { email: ACCOUNTS.admin.email }, { password: "x" }, { email: "", password: "" }]) {
      const r = await api("POST", "/api/auth/login", { body });
      assert.equal(r.status, 400, JSON.stringify(body));
    }
  });
});

describe("GET /api/auth/me", () => {
  test("valid token → current session", async () => {
    const token = await login("admin");
    const r = await api("GET", "/api/auth/me", { token });
    assert.equal(r.status, 200);
    assert.equal(r.body.session.email, ACCOUNTS.admin.email);
    assert.equal(r.body.session.role, "admin");
  });

  test("missing, garbage and forged tokens → 401", async () => {
    assert.equal((await api("GET", "/api/auth/me")).status, 401);
    assert.equal((await api("GET", "/api/auth/me", { token: "not-a-jwt" })).status, 401);
    const forged = jwt.sign({ id: 1, role: "super_admin", email: "superadmin@rd.local" }, "attacker-secret");
    assert.equal((await api("GET", "/api/auth/me", { token: forged })).status, 401);
  });
});

describe("routing", () => {
  test("unknown API route → JSON 404", async () => {
    const r = await api("GET", "/api/does-not-exist");
    assert.equal(r.status, 404);
    assert.equal(r.body.error, "Route not found");
  });
  test("health check", async () => {
    const r = await api("GET", "/health");
    assert.equal(r.status, 200);
    assert.equal(r.body.status, "ok");
  });
});
