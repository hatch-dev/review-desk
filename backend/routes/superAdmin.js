const { Router } = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const prisma = require("../db/prisma");
const { requireAuth, requireSuperAdmin } = require("../middleware/auth");
const { sendWelcomeEmail } = require("../lib/welcomeEmail");
const { getIO } = require("../socket");

const JWT_SECRET = process.env.JWT_SECRET || "dev_secret";

const router = Router();

// Must stay in sync with the AdminAccessLevel enum in prisma/schema.prisma
const ACCESS_LEVELS = ["ContentManager", "Editor", "SEOManager", "MarketingManager", "Developer", "Designer"];

function mapUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    company: user.company || "",
    accessLevel: user.accessLevel || null,
    createdAt: user.createdAt,
  };
}

function mapClient(c) {
  const adminIds = c.clientAdmins
    ? c.clientAdmins.map((ca) => ca.adminId)
    : (c.adminId ? [c.adminId] : []);
  const adminNames = c.clientAdmins
    ? c.clientAdmins.map((ca) => ca.admin?.name).filter(Boolean)
    : (c.admin?.name ? [c.admin.name] : []);
  return {
    id: c.id, name: c.name, email: c.email, company: c.company || "", logo: c.logo || "",
    adminId: c.adminId || null, adminName: c.admin?.name || null,
    adminIds, adminNames,
    createdAt: c.createdAt,
  };
}

function parseId(raw) {
  const asInt = parseInt(raw, 10);
  return Number.isNaN(asInt) ? raw : asInt;
}

// ── ADMINS ────────────────────────────────────────────────────────────────────

router.get("/admins", requireAuth, requireSuperAdmin, async (_req, res) => {
  try {
    const admins = await prisma.user.findMany({ where: { role: "admin" }, orderBy: { createdAt: "desc" } });
    res.json(admins.map(mapUser));
  } catch (err) {
    console.error("[GET /admins]", err);
    res.status(500).json({ error: "Server error" });
  }
});

router.post("/admins", requireAuth, requireSuperAdmin, async (req, res) => {
  const { name, email, password, accessLevel } = req.body;
  if (!name || !email || !password)
    return res.status(400).json({ error: "name, email and password are required" });
  if (accessLevel && !ACCESS_LEVELS.includes(accessLevel))
    return res.status(400).json({ error: "Invalid accessLevel" });
  try {
    const hashedPassword = await bcrypt.hash(password, 10);
    const admin = await prisma.user.create({
      data: {
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password: hashedPassword,
        role: "admin",
        accessLevel: accessLevel || "ContentManager",
      },
    });
    sendWelcomeEmail({ name: admin.name, email: admin.email, password, role: "admin" });
    res.status(201).json(mapUser(admin));
  } catch (err) {
    console.error("[POST /admins]", err);
    if (err.code === "P2002") return res.status(409).json({ error: "Email already exists" });
    res.status(500).json({ error: "Server error" });
  }
});

router.put("/admins/:id", requireAuth, requireSuperAdmin, async (req, res) => {
  const id = parseId(req.params.id);
  const { name, email, password, accessLevel } = req.body;
  if (!name && !email && !password && !accessLevel)
    return res.status(400).json({ error: "Provide at least one field to update" });
  if (accessLevel && !ACCESS_LEVELS.includes(accessLevel))
    return res.status(400).json({ error: "Invalid accessLevel" });
  try {
    const data = {};
    if (name)  data.name  = name.trim();
    if (email) data.email = email.trim().toLowerCase();
    if (password && password.trim()) data.password = await bcrypt.hash(password, 10);
    if (accessLevel) data.accessLevel = accessLevel;
    const admin = await prisma.user.update({ where: { id }, data });

    // Push the change to the admin's own browser session in real time.
    // Access Level is baked into the JWT (that's what every requireAccessLevel
    // check on the server trusts), so it's not enough to just tell the
    // frontend the new value — we reissue a fresh token with it too, or the
    // backend would keep enforcing the old Access Level until the admin
    // logged out and back in.
    if (accessLevel) {
      try {
        const newToken = jwt.sign(
          {
            id: admin.id,
            email: admin.email,
            role: admin.role,
            name: admin.name,
            notificationsEnabled: admin.notificationsEnabled,
            accessLevel: admin.accessLevel,
          },
          JWT_SECRET,
          { expiresIn: "7d" }
        );
        getIO().to(admin.email).emit("session:updated", {
          accessLevel: admin.accessLevel,
          token: newToken,
        });
      } catch (e) {
        console.error("[PUT /admins/:id] socket emit failed:", e.message);
      }
    }

    res.json(mapUser(admin));
  } catch (err) {
    console.error("[PUT /admins/:id]", err);
    if (err.code === "P2002") return res.status(409).json({ error: "Email already exists" });
    if (err.code === "P2025") return res.status(404).json({ error: "Admin not found" });
    res.status(500).json({ error: err.message || "Server error" });
  }
});

router.delete("/admins/:id", requireAuth, requireSuperAdmin, async (req, res) => {
  const id = parseId(req.params.id);
  try {
    await prisma.user.delete({ where: { id } });
    res.json({ message: "Admin deleted" });
  } catch (err) {
    console.error("[DELETE /admins/:id]", err);
    if (err.code === "P2025") return res.status(404).json({ error: "Admin not found" });
    res.status(500).json({ error: err.message || "Server error" });
  }
});

// Lightweight counts for the Admins page overview chart — kept separate from
// /admins and /clients so those lists stay scoped to what they actually manage.
router.get("/overview", requireAuth, requireSuperAdmin, async (_req, res) => {
  try {
    const [admins, superAdmins, clients] = await Promise.all([
      prisma.user.count({ where: { role: "admin" } }),
      prisma.user.count({ where: { role: "super_admin" } }),
      prisma.client.count(),
    ]);
    res.json({ admins, superAdmins, clients });
  } catch (err) {
    console.error("[GET /overview]", err);
    res.status(500).json({ error: "Server error" });
  }
});

// ── CLIENTS (super_admin only) ────────────────────────────────────────────────

router.get("/clients", requireAuth, requireSuperAdmin, async (_req, res) => {
  try {
    const clients = await prisma.client.findMany({
      include: {
        admin: { select: { name: true } },
        clientAdmins: { include: { admin: { select: { id: true, name: true } } } },
      },
      orderBy: { name: "asc" },
    });
    res.json(clients.map(mapClient));
  } catch (err) {
    console.error("[GET /clients]", err);
    res.status(500).json({ error: "Server error" });
  }
});

// Assign or unassign ONE admin to/from a client, without disturbing that
// client's other managers — a client can now be managed by multiple admins.
// body: { adminId, action: "assign" | "unassign" } (action defaults to
// "assign" when adminId is set and "unassign" when it's null, for
// backward compatibility with the old single-admin overwrite call).
router.put("/clients/:id/assign", requireAuth, requireSuperAdmin, async (req, res) => {
  const id = parseId(req.params.id);
  const { adminId, action } = req.body;
  const resolvedAction = action || (adminId ? "assign" : "unassign");
  try {
    const client = await prisma.client.findUnique({ where: { id }, include: { clientAdmins: true } });
    if (!client) return res.status(404).json({ error: "Client not found" });

    if (resolvedAction === "assign") {
      const parsedAdminId = parseInt(adminId);
      const admin = await prisma.user.findUnique({ where: { id: parsedAdminId } });
      if (!admin || admin.role !== "admin")
        return res.status(400).json({ error: "adminId must reference an existing admin" });

      await prisma.clientAdmin.upsert({
        where: { clientId_adminId: { clientId: id, adminId: parsedAdminId } },
        create: { clientId: id, adminId: parsedAdminId },
        update: {},
      });
      // First manager assigned becomes the "primary" admin for legacy display/filtering.
      if (!client.adminId) {
        await prisma.client.update({ where: { id }, data: { adminId: parsedAdminId } });
      }
    } else {
      const parsedAdminId = parseInt(adminId);
      await prisma.clientAdmin.deleteMany({ where: { clientId: id, adminId: parsedAdminId } });
      // If we just removed the primary admin, promote another remaining
      // manager (if any) so the legacy single-admin fields stay meaningful.
      if (client.adminId === parsedAdminId) {
        const remaining = await prisma.clientAdmin.findFirst({ where: { clientId: id, adminId: { not: parsedAdminId } } });
        await prisma.client.update({ where: { id }, data: { adminId: remaining ? remaining.adminId : null } });
      }
    }

    const updated = await prisma.client.findUnique({
      where: { id },
      include: {
        admin: { select: { name: true } },
        clientAdmins: { include: { admin: { select: { id: true, name: true } } } },
      },
    });
    res.json(mapClient(updated));
  } catch (err) {
    console.error("[PUT /clients/:id/assign]", err);
    if (err.code === "P2025") return res.status(404).json({ error: "Client not found" });
    res.status(500).json({ error: "Server error" });
  }
});

router.post("/clients", requireAuth, requireSuperAdmin, async (req, res) => {
  const { name, email, company, password, adminId } = req.body;
  if (!name || !email || !password)
    return res.status(400).json({ error: "name, email and password are required" });
  try {
    const hashed = await bcrypt.hash(password, 10);
    const client = await prisma.client.create({
      data: { name: name.trim(), email: email.trim().toLowerCase(), company: company?.trim() || "", password: hashed, adminId: adminId ? parseInt(adminId) : null },
      include: { admin: { select: { name: true } } },
    });
    await prisma.user.create({
      data: { name: name.trim(), email: email.trim().toLowerCase(), password: hashed, role: "client", company: company?.trim() || "" },
    }).catch(() => {});
    sendWelcomeEmail({ name: client.name, email: client.email, password, role: "client" });
    res.status(201).json(mapClient(client));
  } catch (err) {
    console.error("[POST /clients]", err);
    if (err.code === "P2002") return res.status(409).json({ error: "Email already exists" });
    res.status(500).json({ error: "Server error" });
  }
});

router.put("/clients/:id", requireAuth, requireSuperAdmin, async (req, res) => {
  const { name, email, company, password } = req.body;
  try {
    const old = await prisma.client.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!old) return res.status(404).json({ error: "Client not found" });
    const newEmail = email.trim().toLowerCase();
    const updateData = { name: name.trim(), email: newEmail, company: company?.trim() || "" };
    if (password) updateData.password = await bcrypt.hash(password, 10);
    const client = await prisma.client.update({ where: { id: parseInt(req.params.id) }, data: updateData });
    const userUpdate = { name: name.trim(), email: newEmail };
    if (password) userUpdate.password = updateData.password;
    await prisma.user.updateMany({ where: { email: old.email }, data: userUpdate }).catch(() => {});
    if (old.email !== newEmail) {
      const projects = await prisma.project.findMany({ where: { clientUsers: { has: old.email } } });
      for (const p of projects) {
        await prisma.project.update({
          where: { id: p.id },
          data: { clientUsers: p.clientUsers.map(e => e === old.email ? newEmail : e) },
        });
      }
    }
    res.json(mapClient(client));
  } catch (err) {
    console.error("[PUT /clients/:id]", err);
    if (err.code === "P2002") return res.status(409).json({ error: "Email already exists" });
    res.status(500).json({ error: "Server error" });
  }
});

router.delete("/clients/:id", requireAuth, requireSuperAdmin, async (req, res) => {
  try {
    const client = await prisma.client.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!client) return res.status(404).json({ error: "Client not found" });
    await prisma.client.delete({ where: { id: parseInt(req.params.id) } });
    const projects = await prisma.project.findMany({ where: { clientUsers: { has: client.email } } });
    for (const p of projects) {
      await prisma.project.update({
        where: { id: p.id },
        data: { clientUsers: p.clientUsers.filter(e => e !== client.email) },
      });
    }
    res.json({ success: true });
  } catch (err) {
    console.error("[DELETE /clients/:id]", err);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;