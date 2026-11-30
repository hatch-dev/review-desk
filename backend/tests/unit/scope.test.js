// Unit tests for lib/scope.js — the row-level visibility rules that keep
// one client's data away from another.
const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const scope = require("../../lib/scope");

const superAdmin = { id: 1, role: "super_admin", email: "sa@x" };
const admin = { id: 2, role: "admin", email: "ad@x" };
const client = { id: 3, role: "client", email: "client@x.com" };

describe("clientScope", () => {
  test("super_admin sees every client (empty where)", () => {
    assert.deepEqual(scope.clientScope(superAdmin), {});
  });
  test("admin sees clients they own or co-manage", () => {
    assert.deepEqual(scope.clientScope(admin), {
      OR: [{ adminId: 2 }, { clientAdmins: { some: { adminId: 2 } } }],
    });
  });
  test("clients can never list clients (impossible id)", () => {
    assert.deepEqual(scope.clientScope(client), { id: -1 });
  });
});

describe("projectScope", () => {
  test("super_admin is unrestricted", () => {
    assert.deepEqual(scope.projectScope(superAdmin), {});
  });
  test("admin is limited to projects they own, co-manage, or whose client they manage", () => {
    const where = scope.projectScope(admin);
    assert.ok(Array.isArray(where.OR));
    const json = JSON.stringify(where);
    assert.ok(json.includes('"adminId":2'));
    assert.ok(json.includes("projectAdmins"));
    assert.ok(json.includes("clientRef"));
    // no branch may be empty (an empty {} would match every project)
    for (const branch of where.OR) assert.notDeepEqual(branch, {});
  });
  test("client is limited by their own e-mail only", () => {
    const where = scope.projectScope(client);
    const json = JSON.stringify(where);
    assert.ok(json.includes('"has":"client@x.com"'));
    assert.ok(json.includes('"email":"client@x.com"'));
    assert.ok(!json.includes("adminId"), "client scope must not depend on admin ids");
  });
});

describe("exports", () => {
  test("every exported scope helper returns {} only for super_admin", () => {
    for (const [name, fn] of Object.entries(scope)) {
      if (typeof fn !== "function" || fn.length !== 1) continue;
      let result;
      try { result = fn(client); } catch { continue; }
      if (result && typeof result === "object") {
        assert.notDeepEqual(result, {}, `${name}(client) must not be unrestricted`);
      }
    }
  });
});
