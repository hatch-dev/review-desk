// SEO Project → Documents.
//
// Registered onto the SEO router (routes/seo.js), so every route already runs
// behind requireAuth + requireFullAdmin. Each route then re-checks, through
// getSeoScopedProject() (same helper as Keywords / Backlinks / Content /
// Technical / Analytics / Search Console):
//   - the authenticated admin manages the client,
//   - the project exists and belongs to that exact client,
// and every document query is filtered by BOTH seoProjectId and clientId from
// the verified project row — never from raw request input — so a modified
// documentId, projectId or clientId can't reach another client's files.
// Unknown and not-yours both answer 404, so ids can't be probed.
const multer = require("multer");
const {
  DOCUMENT_MAX_MB,
  DOCUMENT_MAX_BYTES,
  DOCUMENT_TYPES,
  DOCUMENT_STATUSES,
  NAME_MAX,
  DESCRIPTION_MAX,
  validateDocumentFile,
  contentDisposition,
} = require("./seoDocumentFiles");
const storage = require("./seoDocumentStorage");

const upload = multer({
  storage: multer.memoryStorage(),
  // +1 byte: multer also rejects a file of exactly `fileSize` bytes, so give it
  // one byte of headroom and let validateDocumentFile() enforce the real limit
  // (exactly DOCUMENT_MAX_MB is allowed, anything larger gets 413 FILE_TOO_LARGE).
  limits: { fileSize: DOCUMENT_MAX_BYTES + 1, files: 1, fields: 10, fieldSize: 64 * 1024 },
});

function toInt(value) {
  const n = typeof value === "number" ? value : parseInt(value, 10);
  return Number.isInteger(n) && n > 0 && String(n) === String(value).trim() ? n : null;
}

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function sendError(res, err, label) {
  if (err && err.status) return res.status(err.status).json({ error: err.message, code: err.code || null });
  // Never log request bodies, file contents or storage keys.
  console.error(`[seo-documents] ${label}:`, err && err.name ? err.name : "Error", err && err.message ? err.message : "");
  return res.status(500).json({ error: "Server error", code: "SERVER_ERROR" });
}

// Response shape used by the Documents UI. No storage key, bucket or URL.
function mapDocument(d) {
  return {
    id: d.id,
    seoProjectId: d.seoProjectId,
    clientId: d.clientId,
    name: d.name,
    type: d.type,
    description: d.description || "",
    status: d.status,
    fileName: d.originalFileName,
    fileExtension: d.fileExtension,
    mimeType: d.mimeType,
    fileSize: d.fileSize,
    uploadedBy: d.uploadedBy ? { id: d.uploadedBy.id, name: d.uploadedBy.name } : null,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  };
}

const UPLOADED_BY = { uploadedBy: { select: { id: true, name: true } } };

// multer wrapper: turns its errors into the API's { error, code } shape.
function uploadSingle(req, res, next) {
  upload.single("file")(req, res, (err) => {
    if (!err) return next();
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ error: `Document uploads are limited to ${DOCUMENT_MAX_MB} MB.`, code: "FILE_TOO_LARGE" });
    }
    if (err.code === "LIMIT_UNEXPECTED_FILE" || err.code === "LIMIT_FILE_COUNT") {
      return res.status(400).json({ error: "Upload exactly one file in the \"file\" field.", code: "INVALID_UPLOAD" });
    }
    if (err instanceof multer.MulterError) {
      return res.status(400).json({ error: "Invalid upload request.", code: "INVALID_UPLOAD" });
    }
    return sendError(res, err, "upload/parse");
  });
}

module.exports = function registerSeoDocumentRoutes(router, { prisma, getSeoScopedProject }) {
  const documents = prisma.seoDocument;

  async function resolveProject(req, source) {
    const seoProjectId = toInt(source.seoProjectId);
    if (!seoProjectId) throw httpError(400, "seoProjectId required", "PROJECT_REQUIRED");
    const hasClient = source.clientId !== undefined && source.clientId !== "" && source.clientId !== null;
    if (!hasClient) throw httpError(400, "clientId required", "CLIENT_REQUIRED");
    const clientId = toInt(source.clientId);
    if (clientId === null) throw httpError(404, "SEO project not found", "PROJECT_NOT_FOUND");
    const project = await getSeoScopedProject(req.user, seoProjectId, clientId);
    if (!project) throw httpError(404, "SEO project not found", "PROJECT_NOT_FOUND");
    return project;
  }

  // The only way a document is ever loaded: id + verified project + verified client.
  async function findProjectDocument(project, rawId) {
    const id = toInt(rawId);
    if (!id) throw httpError(404, "Document not found", "DOCUMENT_NOT_FOUND");
    const doc = await documents.findFirst({
      where: { id, seoProjectId: project.id, clientId: project.clientId },
      include: UPLOADED_BY,
    });
    if (!doc) throw httpError(404, "Document not found", "DOCUMENT_NOT_FOUND");
    return doc;
  }

  function requireStorage() {
    const missing = storage.missingConfig();
    if (missing.length) {
      throw httpError(503, "Document storage is not configured on the server.", "STORAGE_NOT_CONFIGURED");
    }
  }

  // ── List ──────────────────────────────────────────────────────────────
  router.get("/documents", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      const rows = await documents.findMany({
        where: { seoProjectId: project.id, clientId: project.clientId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        include: UPLOADED_BY,
      });
      res.json(rows.map(mapDocument));
    } catch (err) {
      sendError(res, err, "list");
    }
  });

  // ── Upload (multipart: seoProjectId, clientId, name, type, description?, file) ──
  router.post("/documents", uploadSingle, async (req, res) => {
    let storageKey = null;
    try {
      const body = req.body || {};
      const project = await resolveProject(req, body);

      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (!name) throw httpError(400, "Document name is required.", "NAME_REQUIRED");
      if (name.length > NAME_MAX) throw httpError(400, `Document name must be ${NAME_MAX} characters or fewer.`, "NAME_TOO_LONG");

      const type = typeof body.type === "string" ? body.type.trim() : "";
      if (!type) throw httpError(400, "Please select a document type.", "TYPE_REQUIRED");
      if (!DOCUMENT_TYPES.includes(type)) throw httpError(400, "Invalid document type.", "INVALID_TYPE");

      const description = typeof body.description === "string" ? body.description.trim() : "";
      if (description.length > DESCRIPTION_MAX) {
        throw httpError(400, `Description must be ${DESCRIPTION_MAX} characters or fewer.`, "DESCRIPTION_TOO_LONG");
      }

      let status = "draft";
      if (body.status !== undefined && body.status !== "") {
        if (!DOCUMENT_STATUSES.includes(body.status)) throw httpError(400, "Invalid document status.", "INVALID_STATUS");
        status = body.status;
      }

      const file = validateDocumentFile(req.file);
      requireStorage();

      const key = storage.buildStorageKey(project.clientId, project.id, file.ext);
      try {
        await storage.putDocument(key, req.file.buffer, file.mime);
      } catch (storageErr) {
        console.error("[seo-documents] upload storage error:", storageErr && storageErr.name);
        throw httpError(502, "The file could not be stored. Please try again.", "STORAGE_ERROR");
      }
      storageKey = key;

      const created = await documents.create({
        data: {
          seoProjectId: project.id,
          clientId: project.clientId,
          name,
          type,
          description: description || null,
          status,
          originalFileName: file.fileName,
          fileExtension: file.ext,
          mimeType: file.mime,
          fileSize: req.file.buffer.length,
          storageKey,
          uploadedById: req.user.id,
        },
        include: UPLOADED_BY,
      });
      storageKey = null; // committed
      res.status(201).json(mapDocument(created));
    } catch (err) {
      // Stored the file but couldn't save the record → don't leave an orphan.
      if (storageKey) storage.deleteDocument(storageKey).catch(() => {});
      sendError(res, err, "upload");
    }
  });

  // ── View / download ───────────────────────────────────────────────────
  router.get("/documents/:id/file", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      const doc = await findProjectDocument(project, req.params.id);
      const disposition = req.query.disposition === "inline" ? "inline" : "attachment";
      requireStorage();

      const object = await storage.getDocument(doc.storageKey);
      if (!object || !object.stream) {
        throw httpError(404, "The file for this document is missing from storage. Please upload it again.", "FILE_MISSING");
      }

      res.status(200);
      res.set({
        "Content-Type": doc.mimeType,
        "Content-Disposition": contentDisposition(disposition, doc.originalFileName),
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cache-Control": "private, no-store",
      });
      if (object.contentLength != null) res.set("Content-Length", String(object.contentLength));

      const stream = object.stream;
      stream.on("error", (streamErr) => {
        console.error("[seo-documents] file stream error:", streamErr && streamErr.name);
        if (!res.headersSent) res.status(502).json({ error: "Could not read the file.", code: "STORAGE_ERROR" });
        else res.destroy(streamErr);
      });
      stream.pipe(res);
    } catch (err) {
      sendError(res, err, "file");
    }
  });

  // ── Delete ────────────────────────────────────────────────────────────
  router.delete("/documents/:id", async (req, res) => {
    try {
      const project = await resolveProject(req, { ...(req.body || {}), ...req.query });
      const doc = await findProjectDocument(project, req.params.id);

      // Record first: if the file delete then fails, the orphaned object is
      // unreachable (its key existed only in this row) — never the reverse.
      try {
        await documents.delete({ where: { id: doc.id } });
      } catch (dbErr) {
        if (dbErr && dbErr.code === "P2025") throw httpError(404, "Document not found", "DOCUMENT_NOT_FOUND"); // deleted concurrently
        throw dbErr;
      }
      let fileDeleted = true;
      try {
        await storage.deleteDocument(doc.storageKey);
      } catch (storageErr) {
        fileDeleted = false;
        console.error("[seo-documents] file delete failed:", storageErr && storageErr.name);
      }
      res.json({ id: doc.id, deleted: true, fileDeleted });
    } catch (err) {
      sendError(res, err, "delete");
    }
  });
};

module.exports.helpers = { mapDocument, toInt };
