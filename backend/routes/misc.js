const { Router } = require("express");
const bcrypt = require("bcryptjs");
const prisma = require("../db/prisma");
const { requireAuth, requireAdmin, requireSuperAdmin, requireFullAdmin } = require("../middleware/auth");
const { sendWelcomeEmail } = require("../lib/welcomeEmail");
const { clientScope } = require("../lib/scope");
const { uploadLogo, saveLogo, deleteLogo } = require("../lib/logoUpload");


// Clients — mounted at /api/admin/clients (requireFullAdmin applied by admin.js).
// An `admin` only ever sees/manages the clients they own (client.adminId ===
// their own id). A `super_admin` sees every client and may optionally hand a
// client to a specific admin at creation time via `adminId` in the body.
const clientsRouter = Router();

// ── Company logo upload ─────────────────────────────────────────────────────
// Captured once, when a client is created (or later edited) — never asked
// for again. Stored on the client and mirrored onto every one of their
// projects (see project sync below) as their DEFAULT logo. A project may
// still override this with its own logo — see routes/projects.js, which
// reuses the same uploadLogo/saveLogo/deleteLogo helpers from ../lib/logoUpload.

// Keeps every project belonging to this client showing the same company
// name/logo, the same way the legacy `client` display-name column is kept
// in sync — so nothing needs to be re-entered per project or per promotion.
async function syncClientToProjects(client) {
  const companyLabel = client.company?.trim() || client.name;
  await prisma.project.updateMany({
    where: { clientId: client.id },
    data: { client: companyLabel, companyLogo: client.logo || null },
  }).catch(() => {});
}

// Normalizes a raw body value (string, array of strings, or undefined) into
// a de-duplicated array of ints — mirrors the helper in routes/projects.js.
function toIdList(raw) {
  const arr = Array.isArray(raw) ? raw : (raw ? [raw] : []);
  return [...new Set(arr.map((x) => parseInt(x, 10)).filter((x) => !Number.isNaN(x)))];
}

function mapClient(c, notifMap) {
  const adminIds = c.clientAdmins
    ? c.clientAdmins.map((ca) => ca.adminId)
    : (c.adminId ? [c.adminId] : []);
  const adminNames = c.clientAdmins
    ? c.clientAdmins.map((ca) => ca.admin?.name).filter(Boolean)
    : (c.admin?.name ? [c.admin.name] : []);

  // A client can have Projects work, Prototype work, both (hybrid), or
  // neither yet — used by the Clients page to show which kind of client
  // this is at a glance.
  const projectCount = c._count?.projects ?? 0;
  const projectSharedCount = c._count?.projectClientOf ?? 0;
  const prototypeCount = c._count?.prototypes ?? 0;
  const prototypeSharedCount = c._count?.prototypeClientOf ?? 0;
  const hasProjects = (projectCount + projectSharedCount) > 0;
  const hasPrototypes = (prototypeCount + prototypeSharedCount) > 0;
  const clientType = hasProjects && hasPrototypes
    ? "hybrid"
    : hasPrototypes
      ? "prototype"
      : hasProjects
        ? "projects"
        : "none";

  return {
    id: c.id,
    name: c.name,
    email: c.email,
    company: c.company || "",
    logo: c.logo || "",
    adminId: c.adminId || null,
    adminName: c.admin?.name || null,
    // Full set of managing admins — a client can now be managed by more
    // than one. `adminId`/`adminName` above stay as the "primary" admin.
    adminIds,
    adminNames,
    createdAt: c.createdAt,
    // Email notification preference lives on the linked `users` row (matched
    // by email) — defaults to true if no matching user row is found.
    notificationsEnabled: notifMap ? (notifMap.get(c.email) ?? true) : true,
    // "projects" | "prototype" | "hybrid" | "none"
    clientType,
    hasProjects,
    hasPrototypes,
  };
}

// Client rows don't carry notificationsEnabled themselves — that preference
// lives on the matching `users` row (same email), which is what notify.js
// actually reads when deciding whether to email a recipient.
async function getNotifMap(emails) {
  if (!emails.length) return new Map();
  const users = await prisma.user.findMany({
    where: { email: { in: emails } },
    select: { email: true, notificationsEnabled: true },
  });
  return new Map(users.map((u) => [u.email, u.notificationsEnabled]));
}

clientsRouter.get("/", requireAuth, requireFullAdmin, async (req, res) => {
  const clients = await prisma.client.findMany({
    where: clientScope(req.user),
    include: {
      admin: { select: { name: true } },
      clientAdmins: { include: { admin: { select: { id: true, name: true } } } },
      _count: { select: { projects: true, projectClientOf: true, prototypes: true, prototypeClientOf: true } },
    },
    orderBy: { name: "asc" },
  });
  const notifMap = await getNotifMap(clients.map((c) => c.email));
  res.json(clients.map((c) => mapClient(c, notifMap)));
});

// GET /api/clients/me — a *client* account's own Client record(s) (there's
// normally just one, matched by email). Deliberately NOT gated by
// requireFullAdmin like every other route on this router: the rest of this
// file is the admin-facing "manage every client" list, which a client
// account can't and shouldn't see, but a client still needs to know who
// "they" are — name/company/logo, and whether they've been given Projects
// access, Prototype access, or both (hasProjects/hasPrototypes/clientType
// below) — to render their own dashboard/sidebar correctly. Reuses the same
// mapClient() shape as the admin list above so callers don't need to care
// which endpoint the data came from.
clientsRouter.get("/me", requireAuth, async (req, res) => {
  if (req.user.role !== "client") {
    return res.status(403).json({ error: "This endpoint is for client accounts only" });
  }
  try {
    const clients = await prisma.client.findMany({
      where: { email: req.user.email },
      include: {
        admin: { select: { name: true } },
        clientAdmins: { include: { admin: { select: { id: true, name: true } } } },
        _count: { select: { projects: true, projectClientOf: true, prototypes: true, prototypeClientOf: true } },
      },
      orderBy: { name: "asc" },
    });
    const notifMap = await getNotifMap(clients.map((c) => c.email));
    res.json(clients.map((c) => mapClient(c, notifMap)));
  } catch (err) {
    console.error("[clients/me]", err);
    res.status(500).json({ error: "Server error" });
  }
});

// Admin/super_admin toggles a client's EMAIL notifications only. The in-app
// bell/badge and notification list keep working either way — this just
// mutes/unmutes the email side, mirroring what notify.js already checks.
clientsRouter.patch("/:id/notifications", requireAuth, requireFullAdmin, async (req, res) => {
  const { enabled } = req.body;
  if (typeof enabled !== "boolean") {
    return res.status(400).json({ error: "enabled (boolean) is required" });
  }
  try {
    const client = await prisma.client.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!client) return res.status(404).json({ error: "Client not found" });
    if (req.user.role === "admin" && client.adminId !== req.user.id)
      return res.status(403).json({ error: "You don't manage this client" });

    const user = await prisma.user.update({
      where: { email: client.email },
      data: { notificationsEnabled: enabled },
    });

    res.json({ id: client.id, notificationsEnabled: user.notificationsEnabled });
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Linked user account not found" });
    console.error("[PATCH /clients/:id/notifications]", err);
    res.status(500).json({ error: "Server error" });
  }
});

clientsRouter.post("/", requireAuth, requireFullAdmin, uploadLogo(), async (req, res) => {
  const { name, email, company, password, adminId, adminIds } = req.body;
  if (!name || !email) return res.status(400).json({ error: "name and email required" });
  if (!password || !password.trim()) return res.status(400).json({ error: "password required" });

  // An admin always owns (and is a manager of) the client they create. Only
  // a super_admin may hand a client straight to one or more chosen admins
  // (or leave it unassigned).
  let managerIds;
  if (req.user.role === "admin") {
    managerIds = [req.user.id];
  } else {
    managerIds = toIdList(adminIds);
    if (!managerIds.length) managerIds = toIdList(adminId);
  }

  try {
    if (managerIds.length) {
      const adminsFound = await prisma.user.findMany({ where: { id: { in: managerIds }, role: "admin" } });
      if (adminsFound.length !== managerIds.length) return res.status(400).json({ error: "One or more selected admins were not found" });
    }

    const hashed = await bcrypt.hash(password, 10);
    const logoUrl = req.file ? await saveLogo(req.file) : null;

    const client = await prisma.client.create({
      data: {
        name: name.trim(),
        email: email.trim().toLowerCase(),
        company: company?.trim() || "",
        logo: logoUrl,
        password: hashed,
        adminId: managerIds[0] || null,
        clientAdmins: { create: managerIds.map((id) => ({ adminId: id })) },
      },
      include: {
        admin: { select: { name: true } },
        clientAdmins: { include: { admin: { select: { id: true, name: true } } } },
      },
    });

    await prisma.user.create({
      data: {
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password: hashed,
        role: "client",
        company: company?.trim() || "",
      },
    }).catch(() => {});
    sendWelcomeEmail({ name: client.name, email: client.email, password, role: "client" });
    res.status(201).json(mapClient(client));
  } catch (err) {
    if (err.code === "P2002") return res.status(409).json({ error: "Email already exists" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

clientsRouter.put("/:id", requireAuth, requireFullAdmin, uploadLogo(), async (req, res) => {
  const { name, email, company, password, adminIds } = req.body;
  try {
    const old = await prisma.client.findUnique({
      where: { id: parseInt(req.params.id) },
      include: { clientAdmins: true },
    });
    if (!old) return res.status(404).json({ error: "Client not found" });
    const isManager = old.adminId === req.user.id || old.clientAdmins.some((ca) => ca.adminId === req.user.id);
    if (req.user.role === "admin" && !isManager)
      return res.status(403).json({ error: "You don't manage this client" });

    const newEmail = email.trim().toLowerCase();
    const updateData = { name: name.trim(), email: newEmail, company: company?.trim() || "" };

    // Logo is captured once and reused — only touch it if a new file came in.
    if (req.file) {
      updateData.logo = await saveLogo(req.file);
      if (old.logo) deleteLogo(old.logo).catch(() => {});
    }

    if (password) {
      updateData.password = await bcrypt.hash(password, 10);
    }

    // Reassigning a client's managing admin(s) — only a super_admin may pick
    // multiple / other admins; a regular admin's own management never
    // changes here (mirrors how project admins are reassigned).
    if (req.user.role === "super_admin" && adminIds !== undefined) {
      const managerIds = toIdList(adminIds);
      if (managerIds.length) {
        const adminsFound = await prisma.user.findMany({ where: { id: { in: managerIds }, role: "admin" } });
        if (adminsFound.length !== managerIds.length) return res.status(400).json({ error: "One or more selected admins were not found" });
      }
      updateData.adminId = managerIds[0] || null;
      updateData.clientAdmins = {
        deleteMany: {},
        create: managerIds.map((id) => ({ adminId: id })),
      };
    }

    const client = await prisma.client.update({
      where: { id: parseInt(req.params.id) },
      data: updateData,
      include: {
        admin: { select: { name: true } },
        clientAdmins: { include: { admin: { select: { id: true, name: true } } } },
      },
    });

    const userUpdate = { name: name.trim(), email: newEmail };
    if (password) userUpdate.password = updateData.password;

    await prisma.user.updateMany({
      where: { email: old.email },
      data: userUpdate,
    }).catch(() => {});

    if (old.email !== newEmail) {
      const projects = await prisma.project.findMany({
        where: { clientUsers: { has: old.email } },
      });
      for (const p of projects) {
        await prisma.project.update({
          where: { id: p.id },
          data: { clientUsers: p.clientUsers.map(e => e === old.email ? newEmail : e) },
        });
      }
    }

    // Keep every project's company name/logo showing this client's latest
    // details — so nobody has to re-enter it per project or per promotion.
    await syncClientToProjects(client);

    res.json(mapClient(client));
  } catch (err) {
    if (err.code === "P2002") return res.status(409).json({ error: "Email already exists" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

clientsRouter.delete("/:id", requireAuth, requireFullAdmin, async (req, res) => {
  try {
    const client = await prisma.client.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!client) return res.status(404).json({ error: "Client not found" });
    if (req.user.role === "admin" && client.adminId !== req.user.id)
      return res.status(403).json({ error: "You don't manage this client" });

    await prisma.client.delete({ where: { id: parseInt(req.params.id) } });
    if (client.logo) deleteLogo(client.logo).catch(() => {});

    const projects = await prisma.project.findMany({
      where: { clientUsers: { has: client.email } },
    });
    for (const p of projects) {
      await prisma.project.update({
        where: { id: p.id },
        data: { clientUsers: p.clientUsers.filter(e => e !== client.email) },
      });
    }
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});
// ── Promotion Types ──
const typesRouter = Router();

// This function formats DB data into API response shape
function mapType(t) {
  return {
    id: t.id,
    name: t.name,
    description: t.description || "",
    createdAt: t.createdAt
  };
}

// GET all promotion types
typesRouter.get("/", requireAuth, async (_req, res) => {
  try {
    console.log("==== GET /api/types HIT ====");

    // Fetch types from DB
    const types = await prisma.promotionType.findMany({
      orderBy: { name: "asc" }
    });

    console.log("Types fetched from DB:", types);
    console.log("Total types count:", types.length);

    res.json(types.map(mapType));
  } catch (err) {
    console.error("ERROR in GET /api/types:", err);
    res.status(500).json({
      error: "Failed to fetch promotion types",
      message: err.message
    });
  }
});

// CREATE new promotion type
typesRouter.post("/", requireAuth, async (req, res) => {
  try {
    console.log("==== POST /api/types HIT ====");
    console.log("Request body:", req.body);

    const { name, description } = req.body;

    // Validate input
    if (!name || !name.trim()) {
      console.log("Validation failed: name missing");
      return res.status(400).json({ error: "name required" });
    }

    // Create new type
    const type = await prisma.promotionType.create({
      data: {
        name: name.trim(),
        description: description?.trim() || ""
      }
    });

    console.log("Created type:", type);

    res.status(201).json(mapType(type));
  } catch (err) {
    console.error("ERROR in POST /api/types:", err);
    res.status(500).json({
      error: "Failed to create promotion type",
      message: err.message
    });
  }
});

// UPDATE promotion type
typesRouter.put("/:id", requireAuth, async (req, res) => {
  try {
    console.log("==== PUT /api/types/:id HIT ====");
    console.log("Params:", req.params);
    console.log("Body:", req.body);

    const { name, description } = req.body;
    const id = parseInt(req.params.id);

    if (isNaN(id)) {
      console.log("Invalid ID:", req.params.id);
      return res.status(400).json({ error: "Invalid ID" });
    }

    const type = await prisma.promotionType.update({
      where: { id },
      data: {
        name: name?.trim(),
        description: description?.trim() || ""
      }
    });

    console.log("Updated type:", type);

    res.json(mapType(type));
  } catch (err) {
    if (err.code === "P2025") {
      console.log("Type not found for update");
      return res.status(404).json({ error: "Type not found" });
    }

    console.error("ERROR in PUT /api/types:", err);
    res.status(500).json({
      error: "Failed to update promotion type",
      message: err.message
    });
  }
});

// DELETE promotion type
typesRouter.delete("/:id", requireAuth, async (req, res) => {
  try {
    console.log("==== DELETE /api/types/:id HIT ====");
    console.log("Params:", req.params);

    const id = parseInt(req.params.id);

    if (isNaN(id)) {
      console.log("Invalid ID:", req.params.id);
      return res.status(400).json({ error: "Invalid ID" });
    }

    // Check if type is used in promotions
    const count = await prisma.promotion.count({
      where: { typeId: id }
    });

    console.log("Usage count for type:", count);

    if (count > 0) {
      console.log("Cannot delete, type in use");
      return res.status(409).json({
        error: "Type is used by promotions. Remove those first."
      });
    }

    await prisma.promotionType.delete({
      where: { id }
    });

    console.log("Type deleted successfully");

    res.json({ success: true });
  } catch (err) {
    if (err.code === "P2025") {
      console.log("Type not found for delete");
      return res.status(404).json({ error: "Type not found" });
    }

    console.error("ERROR in DELETE /api/types:", err);
    res.status(500).json({
      error: "Failed to delete promotion type",
      message: err.message
    });
  }
});

//  DEBUG ROUTE (TEMPORARY - check DB directly)
typesRouter.get("/debug/all", async (_req, res) => {
  try {
    console.log("==== DEBUG TYPES + PROMOTIONS ====");

    const types = await prisma.promotionType.findMany();
    const promotions = await prisma.promotion.findMany();

    console.log("ALL TYPES:", types);
    console.log("ALL PROMOTIONS:", promotions);

    res.json({
      types,
      promotions,
      typesCount: types.length,
      promotionsCount: promotions.length
    });
  } catch (err) {
    console.error("DEBUG ERROR:", err);
    res.status(500).json(err);
  }
});

module.exports = { clientsRouter, typesRouter };