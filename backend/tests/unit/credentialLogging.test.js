// Regression tests: credentials must never reach the server log.
//   DEF-003  POST /api/auth/login logged req.body (plaintext password) and the
//            full user row (bcrypt hash).
//   DEF-019  With no mail transport configured, the mailer logged whole e-mail
//            bodies — welcome e-mails contain the new user's password.
process.env.JWT_SECRET = "unit-test-secret";
for (const k of ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "GMAIL_USER", "GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN"]) process.env[k] = "";

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const bcrypt = require("bcryptjs");

// Capture everything written through console.* while a block runs.
function captureConsole() {
  const lines = [];
  const original = {};
  for (const m of ["log", "info", "warn", "error", "debug"]) {
    original[m] = console[m];
    console[m] = (...args) => lines.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
  }
  return { lines, restore: () => Object.assign(console, original) };
}

describe("mailer without a configured transport (DEF-019)", () => {
  const { sendEmail } = require("../../lib/mailer");

  test("logs recipient + subject, never the e-mail body", async () => {
    const cap = captureConsole();
    try {
      await sendEmail({ to: "new.admin@example.com", subject: "Welcome", text: "Email: new.admin@example.com\nPassword: S3cret-Pass!", html: "<p>Password: S3cret-Pass!</p>" });
    } finally { cap.restore(); }
    const log = cap.lines.join("\n");
    assert.ok(log.includes("new.admin@example.com"), "recipient still logged for debugging");
    assert.ok(log.includes("Welcome"), "subject still logged for debugging");
    assert.ok(!log.includes("S3cret-Pass!"), "password from the body must not be logged");
  });
});

describe("POST /api/auth/login logging (DEF-003)", () => {
  const PASSWORD = "Corr3ct-Horse!";
  let hash;
  let handler;
  const user = { id: 7, email: "qa@example.com", name: "QA", role: "admin", notificationsEnabled: true, accessLevel: "Editor" };

  before(async () => {
    hash = await bcrypt.hash(PASSWORD, 4);
    // Replace db/prisma with an in-memory fake before the route module loads it.
    const prismaPath = require.resolve(path.join(__dirname, "../../db/prisma"));
    require.cache[prismaPath] = {
      id: prismaPath, filename: prismaPath, loaded: true,
      exports: { user: { findFirst: async ({ where }) => (where.email === user.email ? { ...user, password: hash } : null) } },
    };
    const router = require("../../routes/auth");
    const layer = router.stack.find((l) => l.route && l.route.path === "/login" && l.route.methods.post);
    handler = layer.route.stack[layer.route.stack.length - 1].handle;
  });
  after(() => { delete require.cache[require.resolve(path.join(__dirname, "../../db/prisma"))]; });

  async function login(body) {
    const res = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
    const cap = captureConsole();
    try { await handler({ body }, res); } finally { cap.restore(); }
    return { res, log: cap.lines.join("\n") };
  }

  const assertNoSecrets = (log, password) => {
    assert.ok(!log.includes(password), "plaintext password must not be logged");
    assert.ok(!log.includes(hash), "bcrypt hash must not be logged");
    assert.ok(!/\$2[aby]\$\d{2}\$/.test(log), "no bcrypt hash of any kind in the log");
  };

  test("successful login: 200 + token, nothing sensitive logged", async () => {
    const { res, log } = await login({ email: "QA@example.com ", password: PASSWORD });
    assert.equal(res.statusCode, 200);
    assert.ok(res.body.token);
    assert.equal(res.body.session.email, user.email);
    assert.ok(!("password" in res.body.session));
    assertNoSecrets(log, PASSWORD);
  });

  test("wrong password: 401, attempted password not logged", async () => {
    const { res, log } = await login({ email: user.email, password: "Wr0ng-Attempt!" });
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.error, "Invalid email or password");
    assertNoSecrets(log, "Wr0ng-Attempt!");
  });

  test("unknown e-mail: same 401, nothing logged about the attempt", async () => {
    const { res, log } = await login({ email: "nobody@example.com", password: "Guess-123!" });
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.error, "Invalid email or password");
    assertNoSecrets(log, "Guess-123!");
  });

  test("missing fields: 400 (behaviour unchanged)", async () => {
    const { res } = await login({ email: user.email });
    assert.equal(res.statusCode, 400);
  });
});
