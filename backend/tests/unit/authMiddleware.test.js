// Unit tests for middleware/auth.js — authentication + role/access guards.
process.env.JWT_SECRET = "unit-test-secret";

const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const {
  requireAuth, requireAdmin, requireSuperAdmin, requireFullAdmin, requireRoles, requireAccessLevel,
} = require("../../middleware/auth");

// Minimal Express req/res doubles.
function run(mw, { headers = {}, user } = {}) {
  const req = { headers, user };
  const res = {
    statusCode: 200, body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  let nextCalled = false;
  mw(req, res, () => { nextCalled = true; });
  return { req, res, nextCalled };
}
const sign = (payload, opts) => jwt.sign(payload, "unit-test-secret", opts);

describe("requireAuth", () => {
  test("401 when the Authorization header is missing", () => {
    const { res, nextCalled } = run(requireAuth);
    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.error, "Not authenticated");
  });

  test("401 for a malformed / non-Bearer header", () => {
    const { res, nextCalled } = run(requireAuth, { headers: { authorization: "Basic abc123" } });
    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 401);
  });

  test("401 for a token signed with a different secret", () => {
    const forged = jwt.sign({ id: 1, role: "super_admin" }, "attacker-secret");
    const { res, nextCalled } = run(requireAuth, { headers: { authorization: `Bearer ${forged}` } });
    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.error, "Invalid or expired token");
  });

  test("401 for an expired token", () => {
    const expired = sign({ id: 1, role: "admin" }, { expiresIn: -10 });
    const { res, nextCalled } = run(requireAuth, { headers: { authorization: `Bearer ${expired}` } });
    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 401);
  });

  test("valid token → next() with the decoded user on req.user", () => {
    const token = sign({ id: 7, email: "a@b.c", role: "admin", name: "A" });
    const { req, nextCalled } = run(requireAuth, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(nextCalled, true);
    assert.equal(req.user.id, 7);
    assert.equal(req.user.role, "admin");
  });
});

describe("role guards", () => {
  const roles = ["super_admin", "admin", "client", undefined];
  const matrix = [
    ["requireAdmin", requireAdmin, ["super_admin", "admin"]],
    ["requireFullAdmin", requireFullAdmin, ["super_admin", "admin"]],
    ["requireSuperAdmin", requireSuperAdmin, ["super_admin"]],
    ["requireRoles(['client'])", requireRoles(["client"]), ["client"]],
  ];
  for (const [name, mw, allowed] of matrix) {
    for (const role of roles) {
      const ok = allowed.includes(role);
      test(`${name}: role=${role ?? "none"} → ${ok ? "allowed" : "403"}`, () => {
        const { res, nextCalled } = run(mw, { user: role ? { role } : undefined });
        assert.equal(nextCalled, ok);
        if (!ok) assert.equal(res.statusCode, 403);
      });
    }
  }
});

describe("requireAccessLevel", () => {
  const mw = requireAccessLevel("Developer", "Editor");
  test("super_admin always passes regardless of access level", () => {
    assert.equal(run(mw, { user: { role: "super_admin" } }).nextCalled, true);
  });
  test("clients are not restricted by admin access levels", () => {
    assert.equal(run(mw, { user: { role: "client" } }).nextCalled, true);
  });
  test("admin with an allowed level passes", () => {
    assert.equal(run(mw, { user: { role: "admin", accessLevel: "Editor" } }).nextCalled, true);
  });
  test("admin with a disallowed / missing level gets 403", () => {
    for (const accessLevel of ["Content Manager", null, undefined]) {
      const { res, nextCalled } = run(mw, { user: { role: "admin", accessLevel } });
      assert.equal(nextCalled, false);
      assert.equal(res.statusCode, 403);
    }
  });
});
