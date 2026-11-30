// API: public (no-login) campaign share links.
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { api, login, assertServerUp } = require("../helpers/api");

before(assertServerUp);

describe("campaign share links", () => {
  let token;
  before(async () => { token = await login("admin"); });
  // leave campaign 1 un-shared, whatever happens
  after(async () => { await api("DELETE", "/api/campaigns/1/share", { token }); });

  test("enable → public link works without login and exposes no private fields", async () => {
    const enabled = await api("POST", "/api/campaigns/1/share", { token });
    assert.equal(enabled.status, 200);
    assert.equal(enabled.body.shareEnabled, true);
    assert.match(enabled.body.shareToken, /^[0-9a-f]{48}$/, "48-char random hex token");

    const pub = await api("GET", `/api/public/campaigns/${enabled.body.shareToken}`);
    assert.equal(pub.status, 200);
    assert.equal(pub.body.id, 1);
    assert.ok(Array.isArray(pub.body.promotions));
    const json = JSON.stringify(pub.body);
    for (const secret of ["clientUsers", "adminId", "shareToken", "password", "client@cognesense.com"]) {
      assert.ok(!json.includes(secret), `public payload must not contain ${secret}`);
    }
  });

  test("a promotion is only reachable with the matching campaign token", async () => {
    const { body } = await api("POST", "/api/campaigns/1/share", { token });
    assert.equal((await api("GET", `/api/public/promotions/1?token=${body.shareToken}`)).status, 200);
    assert.equal((await api("GET", `/api/public/promotions/1?token=${"0".repeat(48)}`)).status, 404);
    assert.equal((await api("GET", "/api/public/promotions/1")).status, 400);
  });

  test("disabling hides the token and the public link stops working", async () => {
    const { body } = await api("POST", "/api/campaigns/1/share", { token });
    const off = await api("PATCH", "/api/campaigns/1/share", { token, body: { enabled: false } });
    assert.equal(off.status, 200);
    assert.equal(off.body.shareEnabled, false);
    assert.equal(off.body.shareToken, null);
    assert.equal((await api("GET", `/api/public/campaigns/${body.shareToken}`)).status, 404);
  });

  test("revoke (DELETE) invalidates the old token for good", async () => {
    const { body } = await api("POST", "/api/campaigns/1/share", { token });
    assert.equal((await api("DELETE", "/api/campaigns/1/share", { token })).status, 200);
    assert.equal((await api("GET", `/api/public/campaigns/${body.shareToken}`)).status, 404);
  });

  test("invalid token → 404; clients cannot manage sharing", async () => {
    assert.equal((await api("GET", "/api/public/campaigns/not-a-real-token")).status, 404);
    const client = await login("client");
    assert.equal((await api("POST", "/api/campaigns/1/share", { token: client })).status, 403);
  });
});
