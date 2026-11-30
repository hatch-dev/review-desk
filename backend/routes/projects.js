const router = require("express").Router();
const prisma  = require("../db/prisma");
const { requireAuth, requireAdmin } = require("../middleware/auth");
const { projectScope } = require("../lib/scope");
const { uploadLogo, saveLogo, deleteLogo } = require("../lib/logoUpload");

const PROJECT_INCLUDE = {
  projectAdmins: { select: { adminId: true } },
  projectClients: { select: { clientId: true } },
};

function mapProject(p) {
  const adminIds = p.projectAdmins ? p.projectAdmins.map((pa) => pa.adminId) : (p.adminId ? [p.adminId] : []);
  const clientIds = p.projectClients ? p.projectClients.map((pc) => pc.clientId) : (p.clientId ? [p.clientId] : []);
  return {
    id: p.id,
    name: p.name,
    client: p.client,
    // companyLogo — the client's own logo, mirrored here (kept in sync by
    // syncClientToProjects in routes/misc.js). Acts as the DEFAULT logo.
    companyLogo: p.companyLogo || "",
    // logo — this project's OWN logo, set independently when the project is
    // created/edited. When present it overrides companyLogo for this project
    // only; every other project under the same client is unaffected.
    logo: p.logo || "",
    clientId: p.clientId || null,
    clientIds,
    owner: p.owner,
    description: p.description || "",
    clientUsers: p.clientUsers || [],
    adminId: p.adminId || null,
    adminIds,
    createdAt: p.createdAt,
  };
}

// Normalizes a raw body value (string, array of strings, or undefined) into
// a de-duplicated array of ints.
function toIdList(raw) {
  const arr = Array.isArray(raw) ? raw : (raw ? [raw] : []);
  return [...new Set(arr.map((x) => parseInt(x, 10)).filter((x) => !Number.isNaN(x)))];
}

router.get("/", requireAuth, async (req, res) => {
  try {
    const projects = await prisma.project.findMany({
      where: projectScope(req.user),
      orderBy: { createdAt: "desc" },
      include: PROJECT_INCLUDE,
    });
    res.json(projects.map(mapProject));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// Get all promotion types
router.get("/types", requireAuth, async (req, res) => {
  try {
    console.log("Fetching promotion types"); // Debug log

    const types = await prisma.promotion_types.findMany({
      orderBy: { id: "asc" }
    });

    res.json(types);
  } catch (err) {
    console.error("Error fetching types:", err);
    res.status(500).json({ error: "Server error" });
  }
});

router.get("/:id", requireAuth, async (req, res) => {
  try {
    const project = await prisma.project.findUnique({
      where: { id: parseInt(req.params.id) },
      include: PROJECT_INCLUDE,
    });
    if (!project) return res.status(404).json({ error: "Project not found" });

    const role = req.user.role;
    if (role === "admin") {
      const isAssignedAdmin = project.adminId === req.user.id
        || project.projectAdmins.some((pa) => pa.adminId === req.user.id);
      let ownsClient = false;
      if (!isAssignedAdmin && project.clientId) {
        const client = await prisma.client.findUnique({ where: { id: project.clientId }, include: { clientAdmins: true } });
        ownsClient = !!client && (client.adminId === req.user.id || client.clientAdmins.some((ca) => ca.adminId === req.user.id));
      }
      if (!isAssignedAdmin && !ownsClient)
        return res.status(403).json({ error: "Access denied" });
    } else if (role !== "super_admin") {
      let hasClientAccess = project.clientUsers.includes(req.user.email);
      if (!hasClientAccess && project.projectClients.length) {
        const clientIds = project.projectClients.map((pc) => pc.clientId);
        const client = await prisma.client.findFirst({ where: { id: { in: clientIds }, email: req.user.email } });
        hasClientAccess = !!client;
      }
      if (!hasClientAccess) return res.status(403).json({ error: "Access denied" });
    }

    res.json(mapProject(project));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

router.post("/", requireAuth, requireAdmin, uploadLogo(), async (req, res) => {
  const { name, clientId, clientIds, adminIds, owner = "Growth Team", description, clientUsers } = req.body;

  let clientIdList = toIdList(clientIds);
  if (!clientIdList.length) clientIdList = toIdList(clientId);
  if (!name || !clientIdList.length) return res.status(400).json({ error: "name and at least one client are required" });

  try {
    const clientsFound = await prisma.client.findMany({ where: { id: { in: clientIdList } }, include: { clientAdmins: true } });
    if (clientsFound.length !== clientIdList.length) return res.status(400).json({ error: "One or more selected clients were not found" });

    // A regular admin may only create projects under clients they manage
    // (either as the primary admin, or one of the additional managers).
    if (req.user.role === "admin") {
      const notOwned = clientsFound.find((c) => c.adminId !== req.user.id && !c.clientAdmins.some((ca) => ca.adminId === req.user.id));
      if (notOwned) return res.status(403).json({ error: "You don't manage this client" });
    }

    // A regular admin can only ever assign themselves. Only a super_admin
    // may hand a project to multiple / other admins.
    let adminIdList;
    if (req.user.role === "super_admin") {
      adminIdList = toIdList(adminIds);
      if (adminIdList.length) {
        const adminsFound = await prisma.user.findMany({ where: { id: { in: adminIdList }, role: "admin" } });
        if (adminsFound.length !== adminIdList.length) return res.status(400).json({ error: "One or more selected admins were not found" });
      } else {
        // Fall back to whichever admins manage the selected clients (primary
        // adminId plus any additional managers in client_admins).
        adminIdList = [...new Set(clientsFound.flatMap((c) => [c.adminId, ...c.clientAdmins.map((ca) => ca.adminId)]).filter(Boolean))];
      }
    } else {
      adminIdList = [req.user.id];
    }

    const primaryClient = clientsFound[0];
    const resolvedClientUsers = Array.isArray(clientUsers) && clientUsers.length
      ? clientUsers
      : clientsFound.map((c) => c.email);

    // Optional project-specific logo, uploaded on the same "logo" field as a
    // client's logo. When given, it overrides the client's logo for THIS
    // project only — companyLogo (the client's own logo) is left untouched
    // and keeps acting as the fallback for every other project.
    const projectLogoUrl = req.file ? await saveLogo(req.file, "project-logos") : null;

    const project = await prisma.project.create({
      data: {
        name: name.trim(),
        client: primaryClient.company?.trim() || primaryClient.name,
        companyLogo: primaryClient.logo || null,
        logo: projectLogoUrl,
        clientId: primaryClient.id,
        owner,
        description: description?.trim() || "",
        clientUsers: resolvedClientUsers,
        adminId: adminIdList[0] || null,
        projectAdmins: { create: adminIdList.map((adminId) => ({ adminId })) },
        projectClients: { create: clientIdList.map((clientId) => ({ clientId })) },
      },
      include: PROJECT_INCLUDE,
    });
    res.status(201).json(mapProject(project));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

router.put("/:id", requireAuth, requireAdmin, uploadLogo(), async (req, res) => {
  const { name, clientId, clientIds, adminIds, owner, description, clientUsers, removeLogo } = req.body;
  try {
    const existing = await prisma.project.findUnique({
      where: { id: parseInt(req.params.id) },
      include: PROJECT_INCLUDE,
    });
    if (!existing) return res.status(404).json({ error: "Project not found" });

    if (req.user.role === "admin") {
      const isAssignedAdmin = existing.adminId === req.user.id
        || existing.projectAdmins.some((pa) => pa.adminId === req.user.id);
      let ownsClient = false;
      if (!isAssignedAdmin && existing.clientId) {
        const currentClient = await prisma.client.findUnique({ where: { id: existing.clientId }, include: { clientAdmins: true } });
        ownsClient = !!currentClient && (currentClient.adminId === req.user.id || currentClient.clientAdmins.some((ca) => ca.adminId === req.user.id));
      }
      if (!isAssignedAdmin && !ownsClient)
        return res.status(403).json({ error: "You don't manage this project" });
    }

    const data = {
      name: name?.trim(),
      owner: owner || "Growth Team",
      description: description?.trim() || "",
    };
    if (clientUsers !== undefined) data.clientUsers = Array.isArray(clientUsers) ? clientUsers : [];

    // This project's own logo — independent of the client's logo.
    // - A new file was uploaded: replace it (and delete the old one, if any).
    // - "removeLogo" was checked with no new file: clear it, falling back
    //   to the client's logo again for this project.
    // - Neither: leave whatever logo (custom or none) it already has.
    if (req.file) {
      data.logo = await saveLogo(req.file, "project-logos");
      if (existing.logo) deleteLogo(existing.logo).catch(() => {});
    } else if (removeLogo === "true" || removeLogo === true) {
      data.logo = null;
      if (existing.logo) deleteLogo(existing.logo).catch(() => {});
    }

    // Reassigning a project's clients (super_admin, or an admin moving it
    // between clients they own).
    let clientIdList = toIdList(clientIds);
    if (!clientIdList.length) clientIdList = toIdList(clientId);
    if (clientIdList.length) {
      const clientsFound = await prisma.client.findMany({ where: { id: { in: clientIdList } }, include: { clientAdmins: true } });
      if (clientsFound.length !== clientIdList.length) return res.status(400).json({ error: "One or more selected clients were not found" });
      if (req.user.role === "admin") {
        const notOwned = clientsFound.find((c) => c.adminId !== req.user.id && !c.clientAdmins.some((ca) => ca.adminId === req.user.id));
        if (notOwned) return res.status(403).json({ error: "You don't manage that client" });
      }
      const primaryClient = clientsFound[0];
      data.clientId = primaryClient.id;
      data.client = primaryClient.company?.trim() || primaryClient.name;
      data.companyLogo = primaryClient.logo || null;
      if (clientUsers === undefined) data.clientUsers = clientsFound.map((c) => c.email);

      data.projectClients = {
        deleteMany: {},
        create: clientIdList.map((cid) => ({ clientId: cid })),
      };
    }

    // Reassigning a project's admins — only a super_admin may pick multiple
    // / other admins; a regular admin's own assignment never changes here.
    if (req.user.role === "super_admin") {
      const adminIdList = toIdList(adminIds);
      if (adminIdList.length) {
        const adminsFound = await prisma.user.findMany({ where: { id: { in: adminIdList }, role: "admin" } });
        if (adminsFound.length !== adminIdList.length) return res.status(400).json({ error: "One or more selected admins were not found" });
        data.adminId = adminIdList[0];
        data.projectAdmins = {
          deleteMany: {},
          create: adminIdList.map((aid) => ({ adminId: aid })),
        };
      }
    }

    const project = await prisma.project.update({
      where: { id: parseInt(req.params.id) },
      data,
      include: PROJECT_INCLUDE,
    });
    res.json(mapProject(project));
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Project not found" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});


router.delete("/:id", requireAuth, requireAdmin, async (req, res) => {
  try {
    const existing = await prisma.project.findUnique({
      where: { id: parseInt(req.params.id) },
      include: PROJECT_INCLUDE,
    });
    if (!existing) return res.status(404).json({ error: "Project not found" });
    if (req.user.role === "admin") {
      const isAssignedAdmin = existing.adminId === req.user.id
        || existing.projectAdmins.some((pa) => pa.adminId === req.user.id);
      let ownsClient = false;
      if (!isAssignedAdmin && existing.clientId) {
        const client = await prisma.client.findUnique({ where: { id: existing.clientId }, include: { clientAdmins: true } });
        ownsClient = !!client && (client.adminId === req.user.id || client.clientAdmins.some((ca) => ca.adminId === req.user.id));
      }
      if (!isAssignedAdmin && !ownsClient)
        return res.status(403).json({ error: "You don't manage this project" });
    }
    await prisma.project.delete({ where: { id: parseInt(req.params.id) } });
    if (existing.logo) deleteLogo(existing.logo).catch(() => {});
    res.json({ success: true });
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Project not found" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;