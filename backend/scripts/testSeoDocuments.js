// HTTP-level tests for SEO Documents: real Express + real multer multipart
// parsing + real streaming. The database is an in-memory stand-in and S3 is an
// in-memory storage driver — no AWS or Postgres needed:
//
//   node scripts/testSeoDocuments.js
const assert = require("assert");
const express = require("express");

process.env.S3_BUCKET_NAME = "test-bucket";
process.env.AWS_REGION = "ap-south-1";

const registerDocuments = require("../lib/seoDocumentRoutes");
const storage = require("../lib/seoDocumentStorage");
const { sanitizeFileName, contentDisposition, validateDocumentFile } = require("../lib/seoDocumentFiles");

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, error: err.message.slice(0, 400) });
  }
}

// ── In-memory storage driver (stands in for S3) ────────────────────────────
const { Readable } = require("stream");
const objects = new Map();
const storageLog = [];
let failNextPut = false;
storage.setDriver({
  async put(key, buffer, contentType) {
    storageLog.push(["put", key]);
    if (failNextPut) { failNextPut = false; const e = new Error("boom"); e.name = "InternalError"; throw e; }
    objects.set(key, { buffer: Buffer.from(buffer), contentType });
  },
  async get(key) {
    storageLog.push(["get", key]);
    const o = objects.get(key);
    return o ? { stream: Readable.from([o.buffer]), contentLength: o.buffer.length } : null;
  },
  async remove(key) {
    storageLog.push(["remove", key]);
    objects.delete(key);
  },
});

// ── In-memory DB ───────────────────────────────────────────────────────────
// Admin 1 manages client 3 (projects 30 "A" and 31 "B"); admin 2 manages client 4 (project 40).
const users = [{ id: 1, name: "Admin One" }, { id: 2, name: "Admin Two" }];
const projects = [
  { id: 30, name: "Project A", clientId: 3 },
  { id: 31, name: "Project B", clientId: 3 },
  { id: 40, name: "Other client project", clientId: 4 },
];
const access = { 1: [3], 2: [4] };
const docs = [];
let docSeq = 0;

function matches(row, where) {
  return Object.entries(where).every(([k, v]) => row[k] === v);
}
function withUploader(d, include) {
  if (!d) return null;
  const copy = { ...d };
  if (include && include.uploadedBy) {
    const u = users.find((x) => x.id === d.uploadedById);
    copy.uploadedBy = u ? { id: u.id, name: u.name } : null;
  }
  return copy;
}
let failNextCreate = false;
const prisma = {
  seoDocument: {
    findMany: async ({ where, include }) => docs
      .filter((d) => matches(d, where))
      .sort((a, b) => (b.createdAt - a.createdAt) || (b.id - a.id))
      .map((d) => withUploader(d, include)),
    findFirst: async ({ where, include }) => withUploader(docs.find((d) => matches(d, where)), include),
    create: async ({ data, include }) => {
      if (failNextCreate) { failNextCreate = false; throw new Error("db down"); }
      const now = new Date(Date.now() + docSeq);
      const row = { id: ++docSeq, createdAt: now, updatedAt: now, ...data };
      docs.push(row);
      return withUploader(row, include);
    },
    delete: async ({ where }) => {
      const i = docs.findIndex((d) => d.id === where.id);
      if (i < 0) { const e = new Error("not found"); e.code = "P2025"; throw e; }
      return docs.splice(i, 1)[0];
    },
  },
};

// Same contract as routes/seo.js getSeoScopedProject().
async function getSeoScopedProject(user, projectId, expectedClientId = null) {
  if (!projectId || Number.isNaN(projectId)) return null;
  const p = projects.find((x) => x.id === projectId);
  if (!p) return null;
  if (expectedClientId != null && p.clientId !== expectedClientId) return null;
  return (access[user.id] || []).includes(p.clientId) ? p : null;
}

// ── App: same order as routes/seo.js — auth first, then the SEO routes ──────
const app = express();
app.use(express.json());
const router = express.Router();
router.use((req, res, next) => {
  const token = (req.headers.authorization || "").replace("Bearer ", "");
  const user = { "token-1": { id: 1, role: "admin" }, "token-2": { id: 2, role: "admin" } }[token];
  if (!user) return res.status(401).json({ error: "Unauthorized" });
  req.user = user;
  next();
});
registerDocuments(router, { prisma, getSeoScopedProject });
app.use("/api/seo", router);

let base;
const H = (user = 1) => ({ Authorization: `Bearer token-${user}` });
const q = (o) => `?${new URLSearchParams(o).toString()}`;
const A = { seoProjectId: "30", clientId: "3" };
const B = { seoProjectId: "31", clientId: "3" };
const OTHER = { seoProjectId: "40", clientId: "4" };

// Minimal but structurally valid samples of each accepted format.
const SAMPLES = {
  "report.pdf": Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"),
  "audit.docx": Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("....[Content_Types].xml word/document.xml PK")]),
  "ranks.xlsx": Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("....[Content_Types].xml xl/workbook.xml PK")]),
  "old.doc": Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(512, 1)]),
  "old.xls": Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(512, 2)]),
  "keywords.csv": Buffer.from("keyword,rank\nseo agency,3\nlocal seo,12\n"),
};

async function uploadDoc({ project = A, user = 1, fileName = "report.pdf", buffer, name = "Q3 Audit", type = "Technical SEO Audit", description = "", extra = {}, mime = "application/octet-stream" } = {}) {
  const fd = new FormData();
  Object.entries({ ...project, name, type, description, ...extra }).forEach(([k, v]) => { if (v !== undefined) fd.append(k, v); });
  if (fileName !== null) fd.append("file", new Blob([buffer || SAMPLES[fileName] || (String(fileName).toLowerCase().endsWith(".pdf") ? SAMPLES["report.pdf"] : Buffer.from("x"))], { type: mime }), fileName);
  const res = await fetch(`${base}/api/seo/documents`, { method: "POST", headers: H(user), body: fd });
  return { status: res.status, body: await res.json() };
}
async function list(project = A, user = 1) {
  const res = await fetch(`${base}/api/seo/documents${q(project)}`, { headers: H(user) });
  return { status: res.status, body: await res.json() };
}
async function getFile(id, project = A, user = 1, disposition = "attachment") {
  const res = await fetch(`${base}/api/seo/documents/${id}/file${q({ ...project, disposition })}`, { headers: H(user) });
  const buf = Buffer.from(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, buf, json: () => JSON.parse(buf.toString("utf8")) };
}
async function del(id, project = A, user = 1) {
  const res = await fetch(`${base}/api/seo/documents/${id}${q(project)}`, { method: "DELETE", headers: H(user) });
  return { status: res.status, body: await res.json() };
}

(async () => {
  const server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;

  await test("empty project list returns [] (no error)", async () => {
    const r = await list(A);
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(r.body, []);
  });

  let pdfDoc;
  await test("upload a PDF to Project A → 201 with UI shape, no storage details", async () => {
    const r = await uploadDoc({ description: "  first audit  " });
    assert.strictEqual(r.status, 201, JSON.stringify(r.body));
    pdfDoc = r.body;
    assert.strictEqual(pdfDoc.name, "Q3 Audit");
    assert.strictEqual(pdfDoc.type, "Technical SEO Audit");
    assert.strictEqual(pdfDoc.status, "draft");
    assert.strictEqual(pdfDoc.description, "first audit");
    assert.strictEqual(pdfDoc.fileName, "report.pdf");
    assert.strictEqual(pdfDoc.fileExtension, "pdf");
    assert.strictEqual(pdfDoc.mimeType, "application/pdf", "MIME comes from the server, not the browser");
    assert.strictEqual(pdfDoc.fileSize, SAMPLES["report.pdf"].length);
    assert.strictEqual(pdfDoc.seoProjectId, 30);
    assert.strictEqual(pdfDoc.clientId, 3);
    assert.deepStrictEqual(pdfDoc.uploadedBy, { id: 1, name: "Admin One" });
    assert.ok(pdfDoc.createdAt && pdfDoc.updatedAt);
    const s = JSON.stringify(pdfDoc);
    for (const leak of ["storageKey", "seo-documents/", "test-bucket", "amazonaws", "/home/", "uploads"]) {
      assert.ok(!s.includes(leak), `response leaked ${leak}`);
    }
    const row = docs.find((d) => d.id === pdfDoc.id);
    assert.ok(row.storageKey.startsWith("seo-documents/3/30/"), row.storageKey);
    assert.ok(/^seo-documents\/3\/30\/[0-9a-f-]{36}\.pdf$/.test(row.storageKey), "server-generated key");
    assert.ok(objects.has(row.storageKey));
  });

  await test("all supported formats upload (PDF, DOCX, DOC, XLSX, XLS, CSV)", async () => {
    for (const fileName of ["audit.docx", "old.doc", "ranks.xlsx", "old.xls", "keywords.csv"]) {
      const r = await uploadDoc({ fileName, name: `Doc ${fileName}`, type: "Other" });
      assert.strictEqual(r.status, 201, `${fileName}: ${JSON.stringify(r.body)}`);
      assert.strictEqual(r.body.fileExtension, fileName.split(".").pop());
    }
  });

  await test("document appears in Project A's list, newest first", async () => {
    const r = await list(A);
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.length, 6);
    assert.strictEqual(r.body[r.body.length - 1].id, pdfDoc.id, "oldest last");
    assert.ok(r.body.every((d) => d.seoProjectId === 30 && d.clientId === 3));
  });

  await test("document does NOT appear in Project B (same client) or another client's project", async () => {
    const b = await list(B);
    assert.strictEqual(b.status, 200);
    assert.deepStrictEqual(b.body, []);
    const other = await list(OTHER, 2);
    assert.strictEqual(other.status, 200);
    assert.deepStrictEqual(other.body, []);
  });

  await test("download returns exact bytes, MIME type, file name and safe headers", async () => {
    const r = await getFile(pdfDoc.id);
    assert.strictEqual(r.status, 200);
    assert.ok(r.buf.equals(SAMPLES["report.pdf"]));
    assert.strictEqual(r.headers.get("content-type"), "application/pdf");
    assert.strictEqual(r.headers.get("content-disposition"), "attachment; filename=\"report.pdf\"; filename*=UTF-8''report.pdf");
    assert.strictEqual(r.headers.get("x-content-type-options"), "nosniff");
    assert.strictEqual(r.headers.get("cache-control"), "private, no-store");
    assert.strictEqual(r.headers.get("content-length"), String(SAMPLES["report.pdf"].length));
  });

  await test("view (inline) uses inline disposition", async () => {
    const r = await getFile(pdfDoc.id, A, 1, "inline");
    assert.strictEqual(r.status, 200);
    assert.ok(r.headers.get("content-disposition").startsWith("inline;"));
    const odd = await getFile(pdfDoc.id, A, 1, "evil");
    assert.ok(odd.headers.get("content-disposition").startsWith("attachment;"), "unknown disposition falls back to attachment");
  });

  await test("modified ids can't reach the document (wrong project / client / user / id)", async () => {
    const cases = [
      [pdfDoc.id, B, 1, "same client, other project"],
      [pdfDoc.id, { seoProjectId: "30", clientId: "4" }, 1, "right project, wrong client"],
      [pdfDoc.id, OTHER, 2, "other admin via their own project"],
      [pdfDoc.id, A, 2, "other admin targeting project A"],
      [999999, A, 1, "non-existent id"],
    ];
    for (const [id, project, user, label] of cases) {
      const f = await getFile(id, project, user);
      assert.strictEqual(f.status, 404, `file: ${label}`);
      const d = await del(id, project, user);
      assert.strictEqual(d.status, 404, `delete: ${label}`);
    }
    assert.ok(docs.some((d) => d.id === pdfDoc.id), "still there");
    const other = await list(A, 2);
    assert.strictEqual(other.status, 404, "other admin can't list project A");
  });

  await test("invalid clientId / projectId / documentId values", async () => {
    for (const bad of ["abc", "0", "-1", "1.5", "30abc", ""]) {
      const r = await list({ seoProjectId: bad, clientId: "3" });
      assert.strictEqual(r.status, 400, `projectId ${JSON.stringify(bad)}`);
    }
    assert.strictEqual((await list({ seoProjectId: "30" })).status, 400, "missing clientId");
    assert.strictEqual((await list({ seoProjectId: "30", clientId: "x" })).status, 404, "garbage clientId");
    for (const badId of ["abc", "0", "1e3", "..%2F..%2Fetc%2Fpasswd"]) {
      const r = await fetch(`${base}/api/seo/documents/${badId}/file${q(A)}`, { headers: H() });
      assert.ok([404].includes(r.status), `docId ${badId} → ${r.status}`);
    }
  });

  await test("unauthorized requests are rejected before anything runs", async () => {
    const before = storageLog.length;
    for (const [method, path] of [
      ["GET", `/api/seo/documents${q(A)}`],
      ["GET", `/api/seo/documents/${pdfDoc.id}/file${q(A)}`],
      ["DELETE", `/api/seo/documents/${pdfDoc.id}${q(A)}`],
    ]) {
      const r = await fetch(`${base}${path}`, { method });
      assert.strictEqual(r.status, 401, `${method} ${path}`);
    }
    const fd = new FormData();
    Object.entries(A).forEach(([k, v]) => fd.append(k, v));
    fd.append("file", new Blob([SAMPLES["report.pdf"]]), "report.pdf");
    const up = await fetch(`${base}/api/seo/documents`, { method: "POST", body: fd, headers: { Authorization: "Bearer nope" } });
    assert.strictEqual(up.status, 401);
    assert.strictEqual(storageLog.length, before, "no storage access without auth");
  });

  await test("upload into another client's project is refused and nothing is stored", async () => {
    const before = objects.size;
    const r = await uploadDoc({ project: OTHER, user: 1 });
    assert.strictEqual(r.status, 404);
    const r2 = await uploadDoc({ project: { seoProjectId: "40", clientId: "3" }, user: 1 });
    assert.strictEqual(r2.status, 404);
    assert.strictEqual(objects.size, before);
  });

  await test("invalid file types are rejected (extension and content checks)", async () => {
    const before = objects.size;
    const cases = [
      [{ fileName: "shell.exe", buffer: Buffer.from("MZ....") }, 415, "UNSUPPORTED_FILE_TYPE"],
      [{ fileName: "page.html", buffer: Buffer.from("<html></html>") }, 415, "UNSUPPORTED_FILE_TYPE"],
      [{ fileName: "noext", buffer: Buffer.from("hello") }, 415, "UNSUPPORTED_FILE_TYPE"],
      [{ fileName: "fake.pdf", buffer: Buffer.from("MZ this is really an exe") }, 415, "FILE_CONTENT_MISMATCH"],
      [{ fileName: "fake.docx", buffer: SAMPLES["ranks.xlsx"] }, 415, "FILE_CONTENT_MISMATCH"],
      [{ fileName: "fake.xls", buffer: SAMPLES["report.pdf"] }, 415, "FILE_CONTENT_MISMATCH"],
      [{ fileName: "binary.csv", buffer: Buffer.from([0x00, 0x01, 0x02, 0xff]) }, 415, "FILE_CONTENT_MISMATCH"],
      [{ fileName: "xss.csv", buffer: Buffer.from("<script>alert(1)</script>") }, 415, "FILE_CONTENT_MISMATCH"],
      [{ fileName: "empty.pdf", buffer: Buffer.alloc(0) }, 400, "EMPTY_FILE"],
      [{ fileName: "bom.csv", buffer: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("<html><script>x</script>")]) }, 415, "FILE_CONTENT_MISMATCH"],
      [{ fileName: "doc.csv", buffer: Buffer.from("  <!DOCTYPE html><p>x") }, 415, "FILE_CONTENT_MISMATCH"],
      [{ fileName: "x.csv", buffer: Buffer.from('<?xml version="1.0"?><svg/>') }, 415, "FILE_CONTENT_MISMATCH"],
    ];
    for (const [opts, status, code] of cases) {
      const r = await uploadDoc({ ...opts, mime: "application/pdf" });
      assert.strictEqual(r.status, status, `${opts.fileName}: ${JSON.stringify(r.body)}`);
      assert.strictEqual(r.body.code, code, opts.fileName);
    }
    assert.strictEqual(objects.size, before, "nothing stored for rejected files");
  });

  await test("size limit is 50 MB: 20 MB and exactly 50 MB accepted, 50 MB + 1 byte → 413 FILE_TOO_LARGE, nothing stored", async () => {
    const MB = 1024 * 1024;
    const pdfOfSize = (bytes) => Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(bytes - 9, 0x20)]); // header is 9 bytes

    const twenty = await uploadDoc({ fileName: "twenty.pdf", buffer: pdfOfSize(20 * MB) });
    assert.strictEqual(twenty.status, 201, "20 MB (the old limit) is accepted");

    const exact = await uploadDoc({ fileName: "limit.pdf", buffer: pdfOfSize(50 * MB) });
    assert.strictEqual(exact.status, 201, "exactly 50 MB is accepted");

    const before = objects.size;
    const over = await uploadDoc({ fileName: "huge.pdf", buffer: pdfOfSize(50 * MB + 1) });
    assert.strictEqual(over.status, 413, "50 MB + 1 byte is rejected");
    assert.strictEqual(over.body.code, "FILE_TOO_LARGE");
    assert.match(over.body.error, /50 MB/);
    assert.strictEqual(objects.size, before, "nothing stored for the rejected file");
  });

  await test("Excel 'CSV (Comma delimited)' in Windows-1252 and UTF-8-with-BOM CSVs are accepted", async () => {
    const ansi = Buffer.from([...Buffer.from("keyword,price\ncaf"), 0xe9, ...Buffer.from(" near me,"), 0xa3, ...Buffer.from("5\n")]);
    const r = await uploadDoc({ fileName: "excel-export.csv", buffer: ansi, type: "Keyword Report" });
    assert.strictEqual(r.status, 201, JSON.stringify(r.body));
    const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("keyword,rank\nकीवर्ड,3\n")]);
    const r2 = await uploadDoc({ fileName: "utf8-bom.csv", buffer: bom, type: "Keyword Report" });
    assert.strictEqual(r2.status, 201, JSON.stringify(r2.body));
    const f = await getFile(r.body.id);
    assert.ok(f.buf.equals(ansi), "bytes are stored and returned unchanged");
  });

  await test("missing / invalid form fields", async () => {
    const cases = [
      [{ name: "" }, "NAME_REQUIRED"],
      [{ name: "   " }, "NAME_REQUIRED"],
      [{ name: "x".repeat(201) }, "NAME_TOO_LONG"],
      [{ type: "" }, "TYPE_REQUIRED"],
      [{ type: "Invoice" }, "INVALID_TYPE"],
      [{ description: "d".repeat(2001) }, "DESCRIPTION_TOO_LONG"],
      [{ extra: { status: "hacked" } }, "INVALID_STATUS"],
      [{ fileName: null }, "FILE_REQUIRED"],
    ];
    for (const [opts, code] of cases) {
      const r = await uploadDoc(opts);
      assert.strictEqual(r.status, 400, `${code}: ${JSON.stringify(r.body)}`);
      assert.strictEqual(r.body.code, code);
    }
    const two = new FormData();
    Object.entries({ ...A, name: "n", type: "Other" }).forEach(([k, v]) => two.append(k, v));
    two.append("file", new Blob([SAMPLES["report.pdf"]]), "a.pdf");
    two.append("file", new Blob([SAMPLES["report.pdf"]]), "b.pdf");
    const r2 = await fetch(`${base}/api/seo/documents`, { method: "POST", headers: H(), body: two });
    assert.strictEqual(r2.status, 400);
    const wrongField = new FormData();
    Object.entries({ ...A, name: "n", type: "Other" }).forEach(([k, v]) => wrongField.append(k, v));
    wrongField.append("attachment", new Blob([SAMPLES["report.pdf"]]), "a.pdf");
    const r3 = await fetch(`${base}/api/seo/documents`, { method: "POST", headers: H(), body: wrongField });
    assert.strictEqual(r3.status, 400);
  });

  await test("path traversal / unsafe file names are neutralised", async () => {
    const r = await uploadDoc({ fileName: "../../etc/passwd.pdf" });
    assert.strictEqual(r.status, 201);
    assert.strictEqual(r.body.fileName, "passwd.pdf");
    const row = docs.find((d) => d.id === r.body.id);
    assert.ok(!row.storageKey.includes(".."), "storage key never uses the file name");
    const r2 = await uploadDoc({ fileName: "..\\..\\win.ini.pdf" });
    assert.strictEqual(r2.body.fileName, "win.ini.pdf");
    const r3 = await uploadDoc({ fileName: "bad\"name;\r\nX-Evil: 1.pdf" });
    assert.strictEqual(r3.status, 201);
    const f = await getFile(r3.body.id);
    assert.strictEqual(f.status, 200);
    assert.ok(!/\r|\n/.test(f.headers.get("content-disposition")));
    assert.strictEqual(f.headers.get("x-evil"), null, "no header injection");
  });

  await test("unicode file names download with RFC 5987 encoding", async () => {
    const r = await uploadDoc({ fileName: "रिपोर्ट सितंबर.pdf" });
    const f = await getFile(r.body.id);
    const cd = f.headers.get("content-disposition");
    assert.ok(cd.includes("filename*=UTF-8''%E0%A4%B0"), cd);
  });

  await test("storage failure on upload → 502 STORAGE_ERROR, no DB record", async () => {
    const before = docs.length;
    failNextPut = true;
    const r = await uploadDoc();
    assert.strictEqual(r.status, 502);
    assert.strictEqual(r.body.code, "STORAGE_ERROR");
    assert.strictEqual(docs.length, before);
  });

  await test("DB failure after storing the file → stored object is cleaned up", async () => {
    const before = objects.size;
    failNextCreate = true;
    const r = await uploadDoc();
    assert.strictEqual(r.status, 500);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.strictEqual(objects.size, before, "no orphan left in storage");
  });

  await test("missing storage config → 503 STORAGE_NOT_CONFIGURED", async () => {
    const saved = process.env.S3_BUCKET_NAME;
    delete process.env.S3_BUCKET_NAME;
    try {
      const r = await uploadDoc();
      assert.strictEqual(r.status, 503);
      assert.strictEqual(r.body.code, "STORAGE_NOT_CONFIGURED");
    } finally {
      process.env.S3_BUCKET_NAME = saved;
    }
  });

  await test("file missing from storage → 404 FILE_MISSING (graceful)", async () => {
    const r = await uploadDoc({ name: "Will vanish" });
    const row = docs.find((d) => d.id === r.body.id);
    objects.delete(row.storageKey);
    const f = await getFile(r.body.id);
    assert.strictEqual(f.status, 404);
    assert.strictEqual(f.json().code, "FILE_MISSING");
  });

  await test("delete removes the record and the stored file; second delete is 404", async () => {
    const row = docs.find((d) => d.id === pdfDoc.id);
    const key = row.storageKey;
    const r = await del(pdfDoc.id);
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(r.body, { id: pdfDoc.id, deleted: true, fileDeleted: true });
    assert.ok(!docs.some((d) => d.id === pdfDoc.id));
    assert.ok(!objects.has(key));
    const again = await del(pdfDoc.id);
    assert.strictEqual(again.status, 404);
    const f = await getFile(pdfDoc.id);
    assert.strictEqual(f.status, 404);
    const l = await list(A);
    assert.ok(!l.body.some((d) => d.id === pdfDoc.id));
  });

  await test("Project B and other client keep working independently", async () => {
    const b = await uploadDoc({ project: B, name: "B only", type: "Keyword Report", fileName: "keywords.csv" });
    assert.strictEqual(b.status, 201);
    const o = await uploadDoc({ project: OTHER, user: 2, name: "Other client doc" });
    assert.strictEqual(o.status, 201);
    const la = await list(A);
    assert.ok(!la.body.some((d) => d.id === b.body.id || d.id === o.body.id));
    const lb = await list(B);
    assert.deepStrictEqual(lb.body.map((d) => d.id), [b.body.id]);
    const cross = await getFile(o.body.id, OTHER, 1);
    assert.strictEqual(cross.status, 404, "admin 1 can't read admin 2's client doc");
    const bFromA = await getFile(b.body.id, A, 1);
    assert.strictEqual(bFromA.status, 404, "project B doc not reachable via project A");
  });

  // ── Unit checks ──────────────────────────────────────────────────────────
  await test("sanitizeFileName / contentDisposition / storage key rules", () => {
    assert.strictEqual(sanitizeFileName("../../x.pdf"), "x.pdf");
    assert.strictEqual(sanitizeFileName("...pdf"), "pdf");
    assert.strictEqual(sanitizeFileName(""), "document");
    assert.ok(sanitizeFileName(`${"a".repeat(500)}.pdf`).endsWith(".pdf"));
    assert.ok(sanitizeFileName(`${"a".repeat(500)}.pdf`).length <= 200);
    assert.ok(!/[\r\n]/.test(contentDisposition("attachment", "a\r\nb.pdf")));
    assert.throws(() => storage.buildStorageKey(1, 2, "../x"));
    assert.throws(() => storage.buildStorageKey("1", 2, "pdf"));
    assert.throws(() => validateDocumentFile({ originalname: "a.pdf", size: 3, buffer: Buffer.from("abc") }));
  });

  await test("existing SEO route modules still register alongside Documents", () => {
    const calls = {};
    const fake = {};
    for (const m of ["get", "post", "put", "patch", "delete"]) fake[m] = (path) => { calls[`${m.toUpperCase()} ${path}`] = true; };
    const scope = async () => null;
    require("../lib/seoContentRoutes")(fake, { prisma: {}, getSeoScopedProject: scope });
    require("../lib/seoTechnicalRoutes")(fake, { prisma: {}, getSeoScopedProject: scope });
    require("../lib/seoAnalyticsRoutes")(fake, { prisma: {}, getSeoScopedProject: scope });
    require("../lib/seoSearchConsoleRoutes")(fake, { prisma: {}, getSeoScopedProject: scope });
    registerDocuments(fake, { prisma: { seoDocument: {} }, getSeoScopedProject: scope });
    for (const key of ["GET /content/summary", "GET /analytics/overview", "GET /search-console/status",
      "GET /documents", "POST /documents", "GET /documents/:id/file", "DELETE /documents/:id"]) {
      assert.ok(calls[key], key);
    }
  });

  server.close();
  for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.ok ? "" : ` — ${r.error}`}`);
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})();
