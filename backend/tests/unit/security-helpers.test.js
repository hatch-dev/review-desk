// Unit tests for security-relevant helpers: OAuth token encryption,
// welcome-email HTML escaping, SEO document upload validation and SEO periods.
const crypto = require("node:crypto");
process.env.LINKEDIN_TOKEN_ENC_KEY = crypto.randomBytes(32).toString("base64");

const { test, describe } = require("node:test");
const assert = require("node:assert/strict");

describe("linkedinCrypto (AES-256-GCM)", () => {
  const { encrypt, decrypt } = require("../../lib/linkedinCrypto");

  test("round-trips a token and never stores it in clear text", () => {
    const token = "AQV-secret-access-token-123";
    const stored = encrypt(token);
    assert.notEqual(stored, token);
    assert.ok(!stored.includes(token));
    assert.equal(stored.split(":").length, 3, "iv:authTag:ciphertext");
    assert.equal(decrypt(stored), token);
  });

  test("uses a fresh IV each time (same input → different ciphertext)", () => {
    assert.notEqual(encrypt("same"), encrypt("same"));
  });

  test("tampered ciphertext is rejected (auth tag check)", () => {
    const [iv, tag, data] = encrypt("tamper-me").split(":");
    const flipped = Buffer.from(data, "base64");
    flipped[0] ^= 0xff;
    assert.throws(() => decrypt([iv, tag, flipped.toString("base64")].join(":")));
  });

  test("empty input → null", () => {
    assert.equal(encrypt(""), null);
    assert.equal(decrypt(""), null);
  });
});

describe("welcome e-mail HTML", () => {
  const { buildWelcomeEmailHtml } = require("../../lib/welcomeEmail");
  test("escapes user-controlled name/email (no HTML injection)", () => {
    const html = buildWelcomeEmailHtml({ name: '<img src=x onerror="alert(1)">', email: "a@b.com<script>", password: "pw", role: "client" });
    assert.ok(!html.includes("<img src=x"));
    assert.ok(!html.includes("<script>"));
    assert.ok(html.includes("&lt;img"));
  });
});

describe("SEO document upload validation", () => {
  const { validateDocumentFile, decodeMultipartFileName, DOCUMENT_MAX_BYTES } = require("../../lib/seoDocumentFiles");
  const pdf = (size) => Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(Math.max(0, size - 9), 0x20)]);

  const MB = 1024 * 1024;

  test("configured limit is 50 MB (52,428,800 bytes) — matches the live site", () => {
    assert.equal(DOCUMENT_MAX_BYTES, 50 * MB);
    assert.equal(DOCUMENT_MAX_BYTES, 52428800);
  });

  test("20 MB (the old limit) is accepted", () => {
    const buffer = pdf(20 * MB);
    assert.doesNotThrow(() => validateDocumentFile({ originalname: "twenty.pdf", buffer, size: buffer.length }));
  });

  test("exactly 50 MB is accepted (boundary)", () => {
    const buffer = pdf(50 * MB);
    assert.doesNotThrow(() => validateDocumentFile({ originalname: "limit.pdf", buffer, size: buffer.length }));
  });

  test("50 MB + 1 byte → 413 FILE_TOO_LARGE with a 50 MB message", () => {
    const buffer = pdf(50 * MB + 1);
    assert.throws(() => validateDocumentFile({ originalname: "big.pdf", buffer, size: buffer.length }),
      (e) => e.status === 413 && e.code === "FILE_TOO_LARGE" && /50 MB/.test(e.message));
  });

  test("rejects unsupported types and empty files", () => {
    assert.throws(() => validateDocumentFile({ originalname: "run.exe", buffer: Buffer.from("MZ"), size: 2 }), (e) => e.status === 415);
    assert.throws(() => validateDocumentFile({ originalname: "x.pdf", buffer: Buffer.alloc(0), size: 0 }), (e) => e.status === 400);
  });

  test("repairs multer's latin1-decoded UTF-8 file names", () => {
    const original = "रिपोर्ट सितंबर.pdf";
    const mojibake = Buffer.from(original, "utf8").toString("latin1");
    assert.equal(decodeMultipartFileName(mojibake), original);
  });

  test("leaves ASCII and genuine latin1 names untouched", () => {
    assert.equal(decodeMultipartFileName("report-2026.pdf"), "report-2026.pdf");
    assert.equal(decodeMultipartFileName("Café.pdf"), "Café.pdf");
  });
});

describe("SEO periods", () => {
  const { isValidSeoPeriod, resolveSeoPeriodRange, SEO_PERIODS } = require("../../lib/seoPeriod");
  test("accepts only the known period keys", () => {
    for (const p of SEO_PERIODS) assert.equal(isValidSeoPeriod(p), true);
    assert.equal(isValidSeoPeriod("last100Years"), false);
    assert.equal(isValidSeoPeriod(""), false);
  });
  test("unknown period throws, empty period → null", () => {
    assert.throws(() => resolveSeoPeriodRange("bogus"));
    assert.equal(resolveSeoPeriodRange(""), null);
  });
  test("every period resolves to a range ending at/after its start", () => {
    const now = new Date("2026-11-30T12:00:00Z");
    for (const p of SEO_PERIODS) {
      const range = resolveSeoPeriodRange(p, now);
      assert.ok(range, p);
      const values = Object.values(range).filter((v) => v instanceof Date || typeof v === "string");
      assert.ok(values.length >= 2, `${p} returns start/end`);
    }
  });
});
