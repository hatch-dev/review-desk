// API: project → campaign CRUD lifecycle and comment create/edit/delete rules.
// Everything created here is deleted again at the end of each test.
const { test, describe, before } = require("node:test");
const assert = require("node:assert/strict");
const { api, login, assertServerUp } = require("../helpers/api");

before(assertServerUp);
const stamp = () => `QA ${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

describe("projects + campaigns", () => {
  test("validation: project needs a name and a client; campaign needs projectId + name", async () => {
    const token = await login("admin");
    assert.equal((await api("POST", "/api/projects", { token, body: { clientId: 1 } })).status, 400);
    assert.equal((await api("POST", "/api/projects", { token, body: { name: "No client" } })).status, 400);
    assert.equal((await api("POST", "/api/projects", { token, body: { name: "Ghost client", clientId: 999999 } })).status, 400);
    assert.equal((await api("POST", "/api/campaigns", { token, body: { name: "No project" } })).status, 400);
  });

  test("create → read → update → delete a project with a campaign", async () => {
    const token = await login("admin");
    const name = stamp();

    const created = await api("POST", "/api/projects", { token, body: { name, clientId: 1, description: "created by API test" } });
    assert.ok([200, 201].includes(created.status), JSON.stringify(created.body));
    const projectId = created.body.id;
    assert.ok(Number.isInteger(projectId));

    try {
      const read = await api("GET", `/api/projects/${projectId}`, { token });
      assert.equal(read.status, 200);
      assert.equal(read.body.name, name);

      const updated = await api("PUT", `/api/projects/${projectId}`, { token, body: { name: `${name} (edited)`, clientId: 1 } });
      assert.equal(updated.status, 200, JSON.stringify(updated.body));
      assert.equal((await api("GET", `/api/projects/${projectId}`, { token })).body.name, `${name} (edited)`);

      const camp = await api("POST", "/api/campaigns", { token, body: { projectId, name: `${name} campaign`, objective: "LeadGen" } });
      assert.ok([200, 201].includes(camp.status), JSON.stringify(camp.body));
      const campaignId = camp.body.id;
      assert.equal((await api("GET", `/api/campaigns/${campaignId}`, { token })).body.projectId, projectId);
      assert.equal((await api("DELETE", `/api/campaigns/${campaignId}`, { token })).status, 200);
      assert.equal((await api("GET", `/api/campaigns/${campaignId}`, { token })).status, 404);
    } finally {
      const del = await api("DELETE", `/api/projects/${projectId}`, { token });
      assert.equal(del.status, 200);
    }
    assert.equal((await api("GET", `/api/projects/${projectId}`, { token })).status, 404);
  });
});

describe("comments", () => {
  test("validation: missing promotionId/body → 400, blank edit → 400, unknown id → 404", async () => {
    const token = await login("client");
    assert.equal((await api("POST", "/api/comments", { token, body: { body: "x" } })).status, 400);
    assert.equal((await api("POST", "/api/comments", { token, body: { promotionId: 1 } })).status, 400);
    assert.equal((await api("PUT", "/api/comments/99999999", { token, body: { body: "   " } })).status, 400);
    assert.equal((await api("DELETE", "/api/comments/99999999", { token })).status, 404);
  });

  test("client posts a rich-text comment; edit/delete permissions are enforced", async () => {
    const client = await login("client");
    const admin = await login("admin");
    const superAdmin = await login("superAdmin");
    const html = "<p>Please make the <strong>logo</strong> bigger</p>";

    const created = await api("POST", "/api/comments", { token: client, body: { promotionId: 1, body: html } });
    assert.equal(created.status, 201);
    assert.equal(created.body.body, html, "rich HTML body is stored as sent");
    assert.equal(created.body.role, "client");
    const id = created.body.id;

    try {
      const list = await api("GET", "/api/comments?promotionId=1", { token: client });
      assert.ok(list.body.some((c) => c.id === id));

      // an admin may not edit someone else's comment; super_admin may
      assert.equal((await api("PUT", `/api/comments/${id}`, { token: admin, body: { body: "hijack" } })).status, 403);
      const edited = await api("PUT", `/api/comments/${id}`, { token: superAdmin, body: { body: "<p>edited by super admin</p>" } });
      assert.equal(edited.status, 200);

      // another client can neither edit nor delete it
      const other = await login("otherClient");
      assert.equal((await api("PUT", `/api/comments/${id}`, { token: other, body: { body: "x" } })).status, 403);
      assert.equal((await api("DELETE", `/api/comments/${id}`, { token: other })).status, 403);
    } finally {
      assert.equal((await api("DELETE", `/api/comments/${id}`, { token: client })).status, 200);
    }
    const after = await api("GET", "/api/comments?promotionId=1", { token: client });
    assert.ok(!after.body.some((c) => c.id === id), "deleted comment is gone");
  });
});
