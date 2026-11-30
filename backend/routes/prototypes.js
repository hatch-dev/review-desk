const router = require("express").Router();
const crypto = require("crypto");
const prisma = require("../db/prisma");
const { requireAuth, requireAdmin, requireAccessLevel } = require("../middleware/auth");
const { projectRelationScope, canAccessProject, clientRelationScope, canAccessClient } = require("../lib/scope");
const multer = require("multer");
const path = require("path");
const { v4: uuidv4 } = require("uuid");
const { s3, PutObjectCommand } = require("../lib/aws-s3");

// ── File upload for IMAGE / PDF-type prototypes ─────────
const FILE_MAX_MB = 10;
const ALLOWED_MIME = /^image\/|^application\/pdf$/;
const fileUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: FILE_MAX_MB * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_MIME.test(file.mimetype)) {
      return cb(new Error("Only image or PDF files are allowed."));
    }
    cb(null, true);
  },
});

function uploadPrototypeFile(req, res, next) {
  fileUpload.single("file")(req, res, (err) => {
    if (!err) return next();
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ error: `File is too large. Maximum allowed size is ${FILE_MAX_MB} MB.` });
    }
    console.error("[prototype file upload]", err);
    return res.status(400).json({ error: err.message || "File upload failed. Please try again." });
  });
}

// POST /api/prototypes/upload-image — used by the "Add/Edit Prototype" modal
router.post("/upload-image", requireAuth, requireAdmin, requireAccessLevel("Developer", "Editor", "Designer"), uploadPrototypeFile, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });
    const ext = path.extname(req.file.originalname).toLowerCase() || (req.file.mimetype === "application/pdf" ? ".pdf" : ".png");
    const filename = `${uuidv4()}${ext}`;
    await s3.send(new PutObjectCommand({
      Bucket: process.env.S3_BUCKET_NAME,
      Key: `prototypes/${filename}`,
      Body: req.file.buffer,
      ContentType: req.file.mimetype,
    }));
    const url = `https://${process.env.S3_BUCKET_NAME}.s3.${process.env.AWS_REGION}.amazonaws.com/prototypes/${filename}`;
    res.json({ url });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "File upload failed. Please try again." });
  }
});

function mapPrototype(p) {
  return {
    id: p.id,
    projectId: p.projectId,
    projectName: p.project?.name || undefined,
    clientId: p.clientId,
    clientName: p.client?.name || undefined,
    // Extra clients this prototype has been given access to, beyond its
    // owning client above.
    sharedClientIds: p.prototypeClients ? p.prototypeClients.map((pc) => pc.clientId) : undefined,
    sharedClients: p.prototypeClients
      ? p.prototypeClients.map((pc) => ({ id: pc.clientId, name: pc.client?.name })).filter((c) => c.name)
      : undefined,
    name: p.name,
    description: p.description || "",
    slug: p.slug || null,
    versionLabel: p.currentVersionLabel || "",
    type: p.type,
    htmlCode: p.htmlCode || "",
    externalUrl: p.externalUrl || "",
    fileUrl: p.fileUrl || "",
    thumbnailUrl: p.thumbnailUrl || "",
    status: p.status,
    createdById: p.createdById || null,
    createdByName: p.createdBy?.name || undefined,
    commentCount: p._count?.comments ?? undefined,
    versionCount: p._count?.versions ?? undefined,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

function mapPrototypeVersion(v) {
  return {
    id: v.id,
    prototypeId: v.prototypeId,
    version: v.version,
    // `label` is the original field name (still used by PrototypeReview);
    label: v.label || "",
    versionLabel: v.label || "",
    type: v.type,
    htmlCode: v.htmlCode || "",
    externalUrl: v.externalUrl || "",
    fileUrl: v.fileUrl || "",
    thumbnailUrl: v.thumbnailUrl || "",
    createdById: v.createdById || null,
    createdByName: v.createdByName || "",
    createdAt: v.createdAt,
  };
}

const prototypeInclude = {
  project: { select: { name: true } },
  client: { select: { name: true } },
  prototypeClients: { include: { client: { select: { name: true } } } },
  _count: { select: { comments: true, versions: true } },
};

// A prototype is visible to a user if either its owning client, its extra
// shared clients, or (for legacy rows) its project match the normal scope
// rules used everywhere else in the app.
function prototypeWhereScope(user) {
  if (user.role === "super_admin") return {};
  return {
    OR: [
      { client: clientRelationScope(user) },
      { prototypeClients: { some: { client: clientRelationScope(user) } } },
      { project: projectRelationScope(user) },
    ],
  };
}

// GET /api/prototypes?projectId=xxx&clientId=xxx
router.get("/", requireAuth, requireAccessLevel("Developer", "Editor", "Designer"), async (req, res) => {
  try {
    const { projectId, clientId } = req.query;
    let where = { ...prototypeWhereScope(req.user) };
    if (projectId) where.projectId = parseInt(projectId);
    if (clientId) where.clientId = parseInt(clientId);

    const prototypes = await prisma.prototype.findMany({
      where,
      include: prototypeInclude,
      orderBy: { createdAt: "desc" },
    });
    res.json(prototypes.map(mapPrototype));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// GET /api/prototypes/:id
router.get("/:id", requireAuth, requireAccessLevel("Developer", "Editor", "Designer"), async (req, res) => {
  try {
    const prototype = await prisma.prototype.findUnique({
      where: { id: parseInt(req.params.id) },
      include: {
        project: true,
        client: true,
        prototypeClients: { include: { client: { select: { name: true } } } },
        createdBy: { select: { name: true } },
        _count: { select: { comments: true, versions: true } },
      },
    });
    if (!prototype) return res.status(404).json({ error: "Prototype not found" });

    if (!(await canViewPrototype(prisma, req.user, prototype))) {
      return res.status(403).json({ error: "Access denied" });
    }

    res.json(mapPrototype(prototype));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// Ownership check used by write endpoints below — a prototype belonging to
// a client is editable by whoever manages that client; a legacy prototype
// still hanging off a project falls back to the project's own rule.
async function canManagePrototype(prisma, user, existing) {
  if (user.role === "super_admin") return true;
  if (user.role !== "admin") return false;
  if (existing.clientId && (await canAccessClient(prisma, user, existing.clientId))) return true;
  if (existing.projectId && (await canAccessProject(prisma, user, existing.projectId))) return true;
  return false;
}

// Only admin & super_admin can create prototypes
router.post("/", requireAuth, requireAdmin, requireAccessLevel("Developer", "Editor", "Designer"), async (req, res) => {
  const {
    projectId, clientId, name, description, type = "HTML",
    htmlCode, externalUrl, fileUrl, thumbnailUrl, status = "Draft",
    sharedClientIds,
  } = req.body;

  if (!name) return res.status(400).json({ error: "name required" });
  if (!clientId && !projectId) {
    return res.status(400).json({ error: "clientId (or, for legacy prototypes, projectId) is required" });
  }

  if (req.user.role === "admin") {
    if (clientId && !(await canAccessClient(prisma, req.user, parseInt(clientId)))) {
      return res.status(403).json({ error: "You don't manage this client" });
    }
    if (!clientId && projectId && !(await canAccessProject(prisma, req.user, parseInt(projectId)))) {
      return res.status(403).json({ error: "You don't manage this project's client" });
    }
  }

  const extraClientIds = [...new Set(
    (Array.isArray(sharedClientIds) ? sharedClientIds : (sharedClientIds ? [sharedClientIds] : []))
      .map((x) => parseInt(x, 10))
      .filter((x) => !Number.isNaN(x) && x !== parseInt(clientId || 0, 10))
  )];

  try {
    const prototype = await prisma.prototype.create({
      data: {
        projectId: projectId ? parseInt(projectId) : null,
        clientId: clientId ? parseInt(clientId) : null,
        name: name.trim(),
        description: description?.trim() || "",
        type,
        htmlCode: type === "HTML" ? (htmlCode || "") : null,
        externalUrl: type === "URL" ? (externalUrl || "") : null,
        fileUrl: (type === "IMAGE" || type === "PDF") ? (fileUrl || "") : null,
        thumbnailUrl: thumbnailUrl || null,
        status,
        createdById: req.user.id,
        prototypeClients: extraClientIds.length
          ? { create: extraClientIds.map((id) => ({ clientId: id })) }
          : undefined,
      },
      include: prototypeInclude,
    });
    res.status(201).json(mapPrototype(prototype));
  } catch (err) {
    if (err.code === "P2003") return res.status(400).json({ error: "Invalid projectId or clientId" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// Only admin & super_admin can edit prototypes
router.put("/:id", requireAuth, requireAdmin, requireAccessLevel("Developer", "Editor", "Designer"), async (req, res) => {
  const {
    name, description, type, htmlCode, externalUrl, fileUrl, thumbnailUrl, status, versionLabel,
    clientId, sharedClientIds,
  } = req.body;

  try {
    const existing = await prisma.prototype.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!existing) return res.status(404).json({ error: "Prototype not found" });
    if (!(await canManagePrototype(prisma, req.user, existing))) {
      return res.status(403).json({ error: "You don't manage this prototype's client" });
    }
    if (clientId !== undefined && req.user.role === "admin" && clientId &&
        !(await canAccessClient(prisma, req.user, parseInt(clientId)))) {
      return res.status(403).json({ error: "You don't manage the target client" });
    }

    const nextType = type || existing.type;
    const nextHtmlCode = nextType === "HTML" ? (htmlCode ?? existing.htmlCode ?? "") : (type ? null : existing.htmlCode);
    const nextExternalUrl = nextType === "URL" ? (externalUrl ?? existing.externalUrl ?? "") : (type ? null : existing.externalUrl);
    const nextFileUrl = (nextType === "IMAGE" || nextType === "PDF") ? (fileUrl ?? existing.fileUrl ?? "") : (type ? null : existing.fileUrl);

    // If the actual rendered content is about to change, keep what it used to
    // be as a version snapshot first 
    const contentChanged =
      nextType !== existing.type ||
      (nextHtmlCode || "") !== (existing.htmlCode || "") ||
      (nextExternalUrl || "") !== (existing.externalUrl || "") ||
      (nextFileUrl || "") !== (existing.fileUrl || "");

    if (contentChanged) {
      const lastVersion = await prisma.prototypeVersion.findFirst({
        where: { prototypeId: existing.id },
        orderBy: { version: "desc" },
      });
      const newVersion = await prisma.prototypeVersion.create({
        data: {
          prototypeId: existing.id,
          version: (lastVersion?.version || 0) + 1,
          label: versionLabel?.trim() || null,
          type: existing.type,
          htmlCode: existing.htmlCode,
          externalUrl: existing.externalUrl,
          fileUrl: existing.fileUrl,
          thumbnailUrl: existing.thumbnailUrl,
          createdById: req.user.id,
          createdByName: req.user.name,
        },
      });

      // Any comments that were pinned to "current" (versionId null)
      await prisma.prototypeComment.updateMany({
        where: { prototypeId: existing.id, versionId: null, parentId: null },
        data: { versionId: newVersion.id },
      });

      // gfedcbazyx — shapes get the same "current" backfill so they stay with the snapshot
      await prisma.prototypeAnnotation.updateMany({
        where: { prototypeId: existing.id, versionId: null },
        data: { versionId: newVersion.id },
      });
    }

    const extraClientIds = sharedClientIds !== undefined
      ? [...new Set(
          (Array.isArray(sharedClientIds) ? sharedClientIds : (sharedClientIds ? [sharedClientIds] : []))
            .map((x) => parseInt(x, 10))
            .filter((x) => !Number.isNaN(x))
        )]
      : undefined;

    const prototype = await prisma.prototype.update({
      where: { id: parseInt(req.params.id) },
      data: {
        name: name?.trim(),
        description: description !== undefined ? (description?.trim() || "") : undefined,
        type: type || undefined,
        htmlCode: nextHtmlCode,
        externalUrl: nextExternalUrl,
        fileUrl: nextFileUrl,
        thumbnailUrl: thumbnailUrl !== undefined ? (thumbnailUrl || null) : undefined,
        status: status || undefined,
        clientId: clientId !== undefined ? (clientId ? parseInt(clientId) : null) : undefined,
        prototypeClients: extraClientIds !== undefined
          ? { deleteMany: {}, create: extraClientIds.filter((id) => id !== (clientId ? parseInt(clientId) : existing.clientId)).map((id) => ({ clientId: id })) }
          : undefined,
      },
      include: prototypeInclude,
    });
    res.json(mapPrototype(prototype));
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Prototype not found" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// Only admin & super_admin can delete prototypes
router.delete("/:id", requireAuth, requireAdmin, requireAccessLevel("Developer", "Editor", "Designer"), async (req, res) => {
  try {
    const existing = await prisma.prototype.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!existing) return res.status(404).json({ error: "Prototype not found" });
    if (!(await canManagePrototype(prisma, req.user, existing))) {
      return res.status(403).json({ error: "You don't manage this prototype's client" });
    }
    await prisma.prototype.delete({ where: { id: parseInt(req.params.id) } });
    res.json({ success: true });
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Prototype not found" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// PUT /api/prototypes/:id/clients
router.put("/:id/clients", requireAuth, requireAdmin, requireAccessLevel("Developer", "Editor", "Designer"), async (req, res) => {
  const { clientIds } = req.body;
  try {
    const existing = await prisma.prototype.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!existing) return res.status(404).json({ error: "Prototype not found" });
    if (!(await canManagePrototype(prisma, req.user, existing))) {
      return res.status(403).json({ error: "You don't manage this prototype's client" });
    }

    const ids = [...new Set((Array.isArray(clientIds) ? clientIds : []).map((x) => parseInt(x, 10)).filter((x) => !Number.isNaN(x) && x !== existing.clientId))];

    const prototype = await prisma.prototype.update({
      where: { id: existing.id },
      data: { prototypeClients: { deleteMany: {}, create: ids.map((id) => ({ clientId: id })) } },
      include: prototypeInclude,
    });
    res.json(mapPrototype(prototype));
  } catch (err) {
    if (err.code === "P2003") return res.status(400).json({ error: "One or more clientIds are invalid" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ── Figma-style pinned comments for the Review view ─────────────────────────

function mapPrototypeComment(c) {
  return {
    id: c.id,
    prototypeId: c.prototypeId,
    authorId: c.authorId,
    author: c.author,
    authorRole: c.authorRole ?? undefined,
    body: c.body,
    edited: c.edited,
    resolved: c.resolved, // mlkjihgfe
    x: c.x,
    y: c.y,
    page: c.page,
    parentId: c.parentId,
    versionId: c.versionId,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    replies: c.replies ? c.replies.map(mapPrototypeComment) : undefined,
  };
}

async function attachAuthorRoles(list) {
  const ids = new Set();
  for (const c of list) {
    if (c.authorId) ids.add(c.authorId);
    for (const r of c.replies || []) if (r.authorId) ids.add(r.authorId);
  }
  if (!ids.size) return list;
  const users = await prisma.user.findMany({
    where: { id: { in: [...ids] } },
    select: { id: true, role: true },
  });
  const roleById = new Map(users.map((u) => [u.id, u.role]));
  const stamp = (c) => ({ ...c, authorRole: c.authorId ? roleById.get(c.authorId) : undefined });
  return list.map((c) => ({ ...stamp(c), replies: (c.replies || []).map(stamp) }));
}

// A super_admin's comment can only ever be edited/deleted
async function canModifyComment(comment, user) {
  const isOwn = comment.authorId === user.id;
  if (isOwn) return true;
  if (!["admin", "super_admin"].includes(user.role)) return false;
  const author = comment.authorId
    ? await prisma.user.findUnique({ where: { id: comment.authorId }, select: { role: true } })
    : null;
  if (author?.role === "super_admin") return false; // protected — only the author above could pass
  return true;
}

// Same visibility rule used by GET /:id 
async function canViewPrototype(prisma, user, prototype) {
  if (!prototype) return false;
  if (user.role === "super_admin") return true;
  if (user.role === "admin") {
    if (prototype.clientId && (await canAccessClient(prisma, user, prototype.clientId))) return true;
    if (prototype.projectId && (await canAccessProject(prisma, user, prototype.projectId))) return true;
    return false;
  }

  // client role
  if (prototype.client?.email === user.email) return true;
  const shared = prototype.prototypeClients
    || (await prisma.prototypeClient.findMany({ where: { prototypeId: prototype.id }, include: { client: true } }));
  if (shared.some((pc) => pc.client?.email === user.email)) return true;

  if (prototype.projectId) {
    const project = prototype.project || (await prisma.project.findUnique({ where: { id: prototype.projectId } }));
    if (project?.clientUsers?.includes(user.email)) return true;
  }
  return false;
}

// GET /api/prototypes/:id/versions 
router.get("/:id/versions", requireAuth, async (req, res) => {
  try {
    const prototype = await prisma.prototype.findUnique({
      where: { id: parseInt(req.params.id) },
      include: { project: true, client: true, prototypeClients: { include: { client: true } } },
    });
    if (!prototype) return res.status(404).json({ error: "Prototype not found" });
    if (!(await canViewPrototype(prisma, req.user, prototype))) {
      return res.status(403).json({ error: "Access denied" });
    }

    const versions = await prisma.prototypeVersion.findMany({
      where: { prototypeId: prototype.id },
      orderBy: { version: "desc" },
    });
    res.json(versions.map(mapPrototypeVersion));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// DELETE /api/prototypes/:id/versions/:versionId
router.delete("/:id/versions/:versionId", requireAuth, requireAdmin, requireAccessLevel("Developer", "Editor", "Designer"), async (req, res) => {
  try {
    const prototype = await prisma.prototype.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!prototype) return res.status(404).json({ error: "Prototype not found" });
    if (!(await canManagePrototype(prisma, req.user, prototype))) {
      return res.status(403).json({ error: "You don't manage this prototype's client" });
    }

    const version = await prisma.prototypeVersion.findUnique({ where: { id: parseInt(req.params.versionId) } });
    if (!version || version.prototypeId !== prototype.id) {
      return res.status(404).json({ error: "Version not found" });
    }

    // Top-level comments cascade-delete their replies automatically 
    await prisma.prototypeComment.deleteMany({ where: { versionId: version.id, parentId: null } });
    await prisma.prototypeAnnotation.deleteMany({ where: { versionId: version.id } }); // ponmlkjihg
    await prisma.prototypeVersion.delete({ where: { id: version.id } });

    res.json({ success: true });
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Version not found" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// PATCH /api/prototypes/:id/versions/:versionId 
router.patch("/:id/versions/:versionId", requireAuth, requireAdmin, requireAccessLevel("Developer", "Editor", "Designer"), async (req, res) => {
  const { versionLabel } = req.body;
  const nextLabel = (versionLabel || "").trim() || null;

  try {
    const prototype = await prisma.prototype.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!prototype) return res.status(404).json({ error: "Prototype not found" });
    if (!(await canManagePrototype(prisma, req.user, prototype))) {
      return res.status(403).json({ error: "You don't manage this prototype's client" });
    }

    if (req.params.versionId === "current") {
      const updated = await prisma.prototype.update({
        where: { id: prototype.id },
        data: { currentVersionLabel: nextLabel },
        include: prototypeInclude,
      });
      return res.json(mapPrototype(updated));
    }

    const versionId = parseInt(req.params.versionId);
    if (Number.isNaN(versionId)) return res.status(400).json({ error: "Invalid versionId" });

    const version = await prisma.prototypeVersion.findUnique({ where: { id: versionId } });
    if (!version || version.prototypeId !== prototype.id) {
      return res.status(404).json({ error: "Version not found" });
    }

    const updated = await prisma.prototypeVersion.update({
      where: { id: versionId },
      data: { label: nextLabel },
    });
    res.json(mapPrototypeVersion(updated));
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Version not found" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});


// GET /api/prototypes/:id/comments — every pinned (top-level) comment plus its replies
router.get("/:id/comments", requireAuth, async (req, res) => {
  try {
    const prototype = await prisma.prototype.findUnique({
      where: { id: parseInt(req.params.id) },
      include: { project: true, client: true, prototypeClients: { include: { client: true } } },
    });
    if (!prototype) return res.status(404).json({ error: "Prototype not found" });
    if (!(await canViewPrototype(prisma, req.user, prototype))) {
      return res.status(403).json({ error: "Access denied" });
    }

    // dcbazyxwvu — only filter when the caller explicitly asks for one version/current;
    // no param = everything, which is what the Review page still relies on (it does its
    // own client-side split across tabs from a single fetch)
    const where = { prototypeId: prototype.id, parentId: null };
    if (req.query.versionId !== undefined) {
      where.versionId = req.query.versionId !== "current" ? parseInt(req.query.versionId) : null;
    }

    const comments = await prisma.prototypeComment.findMany({
      where,
      include: { replies: { orderBy: { createdAt: "asc" } } },
      orderBy: { createdAt: "asc" },
    });
    const withRoles = await attachAuthorRoles(comments);
    res.json(withRoles.map(mapPrototypeComment));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// POST /api/prototypes/:id/comments
router.post("/:id/comments", requireAuth, async (req, res) => {
  const { body, x, y, page, parentId, versionId } = req.body;
  if (!body?.trim()) return res.status(400).json({ error: "body required" });

  try {
    const prototype = await prisma.prototype.findUnique({
      where: { id: parseInt(req.params.id) },
      include: { project: true, client: true, prototypeClients: { include: { client: true } } },
    });
    if (!prototype) return res.status(404).json({ error: "Prototype not found" });
    if (!(await canViewPrototype(prisma, req.user, prototype))) {
      return res.status(403).json({ error: "Access denied" });
    }

    let parent = null;
    let pinVersionId = null;
    let pinPage = null;
    if (parentId) {
      parent = await prisma.prototypeComment.findUnique({ where: { id: parseInt(parentId) } });
      if (!parent || parent.prototypeId !== prototype.id) {
        return res.status(400).json({ error: "Invalid parentId" });
      }
      pinVersionId = parent.versionId; // wutsrqponml — reply always rides along with its own thread's version
      pinPage = parent.page; // same page as the pin it's replying to
    } else if (typeof x !== "number" || typeof y !== "number") {
      return res.status(400).json({ error: "x and y are required to drop a new pinned comment" });
    } else if (versionId !== undefined && versionId !== null && versionId !== "current") {
      const v = await prisma.prototypeVersion.findUnique({ where: { id: parseInt(versionId) } });
      if (!v || v.prototypeId !== prototype.id) return res.status(400).json({ error: "Invalid versionId" });
      pinVersionId = v.id;
    }
    if (!parent && typeof page === "number") pinPage = page;

    const comment = await prisma.prototypeComment.create({
      data: {
        prototypeId: prototype.id,
        body: body.trim(),
        author: req.user.name,
        authorId: req.user.id,
        x: parent ? null : Math.max(0, Math.min(100, x)),
        y: parent ? null : Math.max(0, Math.min(100, y)),
        page: pinPage,
        parentId: parent ? parent.id : null,
        versionId: pinVersionId,
      },
    });
    res.status(201).json(mapPrototypeComment({ ...comment, authorRole: req.user.role, replies: [] }));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// PUT /api/prototypes/comments/:commentId — edit own comment, or admin/super_admin
router.put("/comments/:commentId", requireAuth, async (req, res) => {
  const { body } = req.body;
  if (!body?.trim()) return res.status(400).json({ error: "body required" });

  try {
    const comment = await prisma.prototypeComment.findUnique({ where: { id: parseInt(req.params.commentId) } });
    if (!comment) return res.status(404).json({ error: "Comment not found" });

    if (!(await canModifyComment(comment, req.user))) {
      return res.status(403).json({ error: "Cannot edit this comment" });
    }

    const updated = await prisma.prototypeComment.update({
      where: { id: comment.id },
      data: { body: body.trim(), edited: true },
    });
    res.json(mapPrototypeComment(updated));
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Comment not found" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// PATCH /api/prototypes/comments/:commentId/resolve — hide/show a thread (Image 2 toggle)
router.patch("/comments/:commentId/resolve", requireAuth, async (req, res) => {
  try {
    const comment = await prisma.prototypeComment.findUnique({ where: { id: parseInt(req.params.commentId) } });
    if (!comment) return res.status(404).json({ error: "Comment not found" });
    if (comment.parentId) return res.status(400).json({ error: "Only the top-level pin can be resolved" });

    if (!(await canModifyComment(comment, req.user))) {
      return res.status(403).json({ error: "Cannot resolve this comment" });
    }

    // ihgfedcbaz — flip unless the caller explicitly asked for a state
    const nextResolved = typeof req.body.resolved === "boolean" ? req.body.resolved : !comment.resolved;
    const updated = await prisma.prototypeComment.update({
      where: { id: comment.id },
      data: { resolved: nextResolved },
    });
    res.json(mapPrototypeComment(updated));
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Comment not found" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// DELETE /api/prototypes/comments/:commentId 
router.delete("/comments/:commentId", requireAuth, async (req, res) => {
  try {
    const comment = await prisma.prototypeComment.findUnique({ where: { id: parseInt(req.params.commentId) } });
    if (!comment) return res.status(404).json({ error: "Comment not found" });

    if (!(await canModifyComment(comment, req.user))) {
      return res.status(403).json({ error: "Cannot delete this comment" });
    }

    await prisma.prototypeComment.delete({ where: { id: comment.id } });
    res.json({ success: true });
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Comment not found" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ── Version-scoped shapes (rectangle/arrow/pencil/text toolbar) ────────────

function mapAnnotation(a) {
  return {
    id: a.id,
    prototypeId: a.prototypeId,
    versionId: a.versionId,
    authorId: a.authorId,
    author: a.author,
    type: a.type,
    data: a.data,
    createdAt: a.createdAt,
  };
}

// GET /api/prototypes/:id/shapes?versionId=xx (or "current"/omitted = live content)
router.get("/:id/shapes", requireAuth, async (req, res) => {
  try {
    const prototype = await prisma.prototype.findUnique({
      where: { id: parseInt(req.params.id) },
      include: { project: true, client: true, prototypeClients: { include: { client: true } } },
    });
    if (!prototype) return res.status(404).json({ error: "Prototype not found" });
    if (!(await canViewPrototype(prisma, req.user, prototype))) {
      return res.status(403).json({ error: "Access denied" });
    }

    // tsrqponmlk — no versionId param = every shape across every version, so the
    // Review page can fetch once and split by tab client-side like it does for comments
    const where = { prototypeId: prototype.id };
    if (req.query.versionId !== undefined) {
      where.versionId = req.query.versionId !== "current" ? parseInt(req.query.versionId) : null;
    }

    const shapes = await prisma.prototypeAnnotation.findMany({
      where,
      orderBy: { createdAt: "asc" },
    });
    res.json(shapes.map(mapAnnotation));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// POST /api/prototypes/:id/shapes
router.post("/:id/shapes", requireAuth, async (req, res) => {
  const { type, data, versionId } = req.body;
  if (!["rectangle", "arrow", "pencil", "text"].includes(type)) {
    return res.status(400).json({ error: "Invalid shape type" });
  }
  if (!data || typeof data !== "object") return res.status(400).json({ error: "data required" });

  try {
    const prototype = await prisma.prototype.findUnique({
      where: { id: parseInt(req.params.id) },
      include: { project: true, client: true, prototypeClients: { include: { client: true } } },
    });
    if (!prototype) return res.status(404).json({ error: "Prototype not found" });
    if (!(await canViewPrototype(prisma, req.user, prototype))) {
      return res.status(403).json({ error: "Access denied" });
    }

    let pinVersionId = null;
    if (versionId !== undefined && versionId !== null && versionId !== "current") {
      const v = await prisma.prototypeVersion.findUnique({ where: { id: parseInt(versionId) } });
      if (!v || v.prototypeId !== prototype.id) return res.status(400).json({ error: "Invalid versionId" });
      pinVersionId = v.id;
    }

    const shape = await prisma.prototypeAnnotation.create({
      data: {
        prototypeId: prototype.id,
        versionId: pinVersionId,
        authorId: req.user.id,
        author: req.user.name,
        type,
        data,
      },
    });
    res.status(201).json(mapAnnotation(shape));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// DELETE /api/prototypes/shapes/:shapeId
router.delete("/shapes/:shapeId", requireAuth, async (req, res) => {
  try {
    const shape = await prisma.prototypeAnnotation.findUnique({ where: { id: parseInt(req.params.shapeId) } });
    if (!shape) return res.status(404).json({ error: "Shape not found" });

    // eonmlkjihg — same own-or-admin rule as comment delete
    const isOwn = shape.authorId === req.user.id;
    const isAdmin = ["admin", "super_admin"].includes(req.user.role);
    if (!isOwn && !isAdmin) return res.status(403).json({ error: "Cannot delete this shape" });

    await prisma.prototypeAnnotation.delete({ where: { id: shape.id } });
    res.json({ success: true });
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Shape not found" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ── Public link sharing (single prototype) ─────────────────────────────────
// Same model as promotion/campaign sharing:
//   1. Public link  (/share/prototype/:shareToken) — no login required,
//      strictly VIEW-ONLY access to this prototype's current content.
//   2. Login-required link (/prototype/:id/versions) — the normal in-app URL.
// These four routes manage the public link only — admin/super_admin only.

function generateShareToken() {
  return crypto.randomBytes(24).toString("hex"); // 48-char unguessable token
}

function mapShareStatus(p) {
  return {
    prototypeId: p.id,
    shareEnabled: p.shareEnabled,
    shareToken: p.shareEnabled ? p.shareToken : null,
  };
}

// Shared guard used by all /:id/share routes below.
async function assertCanManagePrototypeShare(req, res, prototypeId) {
  const prototype = await prisma.prototype.findUnique({ where: { id: prototypeId } });
  if (!prototype) {
    res.status(404).json({ error: "Prototype not found" });
    return null;
  }
  if (!(await canManagePrototype(prisma, req.user, prototype))) {
    res.status(403).json({ error: "You don't manage this prototype's client" });
    return null;
  }
  return prototype;
}

// GET /api/prototypes/:id/share — current sharing status
router.get("/:id/share", requireAuth, requireAdmin, requireAccessLevel("Developer", "Editor", "Designer"), async (req, res) => {
  try {
    const prototype = await assertCanManagePrototypeShare(req, res, parseInt(req.params.id));
    if (!prototype) return;
    res.json(mapShareStatus(prototype));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// POST /api/prototypes/:id/share — (re)generate the public link and turn sharing on
router.post("/:id/share", requireAuth, requireAdmin, requireAccessLevel("Developer", "Editor", "Designer"), async (req, res) => {
  try {
    const prototype = await assertCanManagePrototypeShare(req, res, parseInt(req.params.id));
    if (!prototype) return;

    const updated = await prisma.prototype.update({
      where: { id: prototype.id },
      data: { shareToken: generateShareToken(), shareEnabled: true },
    });
    res.json(mapShareStatus(updated));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// PATCH /api/prototypes/:id/share — turn the existing public link on/off without changing it
router.patch("/:id/share", requireAuth, requireAdmin, requireAccessLevel("Developer", "Editor", "Designer"), async (req, res) => {
  const { enabled } = req.body;
  try {
    const prototype = await assertCanManagePrototypeShare(req, res, parseInt(req.params.id));
    if (!prototype) return;

    const updated = await prisma.prototype.update({
      where: { id: prototype.id },
      data: {
        // If turning sharing on but no token exists yet (never generated), create one.
        shareToken: enabled && !prototype.shareToken ? generateShareToken() : undefined,
        shareEnabled: Boolean(enabled),
      },
    });
    res.json(mapShareStatus(updated));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// DELETE /api/prototypes/:id/share — revoke the public link entirely (old link stops working forever)
router.delete("/:id/share", requireAuth, requireAdmin, requireAccessLevel("Developer", "Editor", "Designer"), async (req, res) => {
  try {
    const prototype = await assertCanManagePrototypeShare(req, res, parseInt(req.params.id));
    if (!prototype) return;

    const updated = await prisma.prototype.update({
      where: { id: prototype.id },
      data: { shareToken: null, shareEnabled: false },
    });
    res.json(mapShareStatus(updated));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;