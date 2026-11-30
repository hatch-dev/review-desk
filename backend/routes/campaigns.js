const router = require("express").Router();
const crypto = require("crypto");
const prisma = require("../db/prisma");
const { requireAuth, requireAdmin } = require("../middleware/auth");
const { notify } = require("../lib/notify");
const { projectRelationScope, canAccessProject } = require("../lib/scope");

function generateShareToken() {
  return crypto.randomBytes(24).toString("hex"); // 48-char unguessable token
}

function mapShareStatus(c) {
  return {
    campaignId: c.id,
    shareEnabled: c.shareEnabled,
    shareToken: c.shareEnabled ? c.shareToken : null,
    feedbackEnabled: c.feedbackEnabled,
  };
}

// Shared guard used by all /:id/share routes below — only admins that
// manage this campaign's project (or a super_admin) may view/change sharing.
async function assertCanManageCampaign(req, res, campaignId) {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });
  if (!campaign) {
    res.status(404).json({ error: "Campaign not found" });
    return null;
  }
  if (req.user.role === "admin" && !(await canAccessProject(prisma, req.user, campaign.projectId))) {
    res.status(403).json({ error: "You don't manage this project's client" });
    return null;
  }
  return campaign;
}

function mapCampaign(c) {
  return {
    id: c.id,
    projectId: c.projectId,
    name: c.name,
    description: c.description || "",
    objective: c.objective ? c.objective.replace("_", " ") : null,
    status: c.status,
    startDate: c.startDate,
    endDate: c.endDate,
    budget: c.budget ? Number(c.budget) : null,
    channels: c.channels || [],
    tags: c.tags || [],
    createdById: c.createdById || null,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    // convenience counts when included
    promotionCount: c._count?.promotions ?? undefined,
  };
}

function toDbObjective(o) {
  if (!o) return undefined;
  return o.replace(" ", "_");
}

// GET /api/campaigns?projectId=xxx
router.get("/", requireAuth, async (req, res) => {
  try {
    const { projectId } = req.query;
    const role = req.user.role;

    let where = { project: projectRelationScope(req.user) };
    if (projectId) where.projectId = parseInt(projectId);

    const campaigns = await prisma.campaign.findMany({
      where,
      include: { _count: { select: { promotions: true } } },
      orderBy: { createdAt: "desc" },
    });
    res.json(campaigns.map(mapCampaign));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

router.get("/:id", requireAuth, async (req, res) => {
  try {
    const campaign = await prisma.campaign.findUnique({
      where: { id: parseInt(req.params.id) },
      include: { project: true, _count: { select: { promotions: true } } },
    });
    if (!campaign) return res.status(404).json({ error: "Campaign not found" });

    const role = req.user.role;
    if (role === "admin") {
      const ok = await canAccessProject(prisma, req.user, campaign.projectId);
      if (!ok) return res.status(403).json({ error: "Access denied" });
    } else if (role !== "super_admin" && !campaign.project.clientUsers.includes(req.user.email)) {
      return res.status(403).json({ error: "Access denied" });
    }

    res.json(mapCampaign(campaign));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// Only admin & super_admin can create campaigns
router.post("/", requireAuth, requireAdmin, async (req, res) => {
  const {
    projectId, name, description, objective, status = "Draft",
    startDate, endDate, budget, channels = [], tags = [],
  } = req.body;

  if (!projectId || !name) {
    return res.status(400).json({ error: "projectId and name required" });
  }

  if (req.user.role === "admin" && !(await canAccessProject(prisma, req.user, parseInt(projectId)))) {
    return res.status(403).json({ error: "You don't manage this project's client" });
  }

  try {
    const campaign = await prisma.campaign.create({
      data: {
        projectId: parseInt(projectId),
        name: name.trim(),
        description: description?.trim() || "",
        objective: toDbObjective(objective),
        status,
        startDate: startDate ? new Date(startDate) : null,
        endDate: endDate ? new Date(endDate) : null,
        budget: budget !== undefined && budget !== "" ? budget : null,
        channels,
        tags,
        createdById: req.user.id,
      },
    });
    res.status(201).json(mapCampaign(campaign));

    // notify this project's clients that a new campaign was added
    try {
      const project = await prisma.project.findUnique({ where: { id: campaign.projectId } });
      if (project?.clientUsers?.length) {
        notify({
          recipients: project.clientUsers.map((email) => ({ email, role: "client" })),
          type: "campaign_created",
          title: "New campaign added",
          message: `${req.user.name} added a new campaign "${campaign.name}" to your project.`,
          projectId: project.id,
          link: `/campaigns/${campaign.id}`,
          details: [
            { label: "Status", value: campaign.status },
          ],
          sendEmail: false, // in-app bell only — email goes out when sent for approval
        });
      }
    } catch (notifyErr) {
      console.error("[notify] campaign_created failed:", notifyErr.message);
    }
  } catch (err) {
    if (err.code === "P2003") return res.status(400).json({ error: "Invalid projectId" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// Only admin & super_admin can edit campaigns
router.put("/:id", requireAuth, requireAdmin, async (req, res) => {
  const {
    name, description, objective, status,
    startDate, endDate, budget, channels, tags,
  } = req.body;

  try {
    const existing = await prisma.campaign.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!existing) return res.status(404).json({ error: "Campaign not found" });
    if (req.user.role === "admin" && !(await canAccessProject(prisma, req.user, existing.projectId))) {
      return res.status(403).json({ error: "You don't manage this project's client" });
    }

    const campaign = await prisma.campaign.update({
      where: { id: parseInt(req.params.id) },
      data: {
        name: name?.trim(),
        description: description?.trim() || "",
        objective: objective !== undefined ? toDbObjective(objective) : undefined,
        status: status || undefined,
        startDate: startDate !== undefined ? (startDate ? new Date(startDate) : null) : undefined,
        endDate: endDate !== undefined ? (endDate ? new Date(endDate) : null) : undefined,
        budget: budget !== undefined ? (budget === "" ? null : budget) : undefined,
        channels: channels || undefined,
        tags: tags || undefined,
      },
    });
    res.json(mapCampaign(campaign));
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Campaign not found" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// Only admin & super_admin can delete campaigns
// Deleting a campaign cascades to its promotions -> posts -> comments (see schema onDelete: Cascade)
router.delete("/:id", requireAuth, requireAdmin, async (req, res) => {
  try {
    const existing = await prisma.campaign.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!existing) return res.status(404).json({ error: "Campaign not found" });
    if (req.user.role === "admin" && !(await canAccessProject(prisma, req.user, existing.projectId))) {
      return res.status(403).json({ error: "You don't manage this project's client" });
    }
    await prisma.campaign.delete({ where: { id: parseInt(req.params.id) } });
    res.json({ success: true });
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Campaign not found" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ── Public link sharing ───────────────────────────────────────────────────
// A campaign can have TWO ways to be shared:
//   1. Public link  (/share/campaign/:shareToken) — no login required,
//      strictly VIEW-ONLY access to the campaign's promotions.
//   2. Login-required link (/campaigns/:id) — the normal in-app URL. Anyone
//      opening it must sign in first; once signed in, standard role-based
//      permissions apply (admin/super_admin can create/edit/delete, exactly
//      like everywhere else in the app).
// These four routes manage the public link only — admin/super_admin only.

// GET /api/campaigns/:id/share — current sharing status for this campaign
router.get("/:id/share", requireAuth, requireAdmin, async (req, res) => {
  try {
    const campaign = await assertCanManageCampaign(req, res, parseInt(req.params.id));
    if (!campaign) return;
    res.json(mapShareStatus(campaign));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// POST /api/campaigns/:id/share — (re)generate the public link and turn sharing on
router.post("/:id/share", requireAuth, requireAdmin, async (req, res) => {
  try {
    const campaign = await assertCanManageCampaign(req, res, parseInt(req.params.id));
    if (!campaign) return;

    const updated = await prisma.campaign.update({
      where: { id: campaign.id },
      data: { shareToken: generateShareToken(), shareEnabled: true },
    });
    res.json(mapShareStatus(updated));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// PATCH /api/campaigns/:id/share — turn the existing public link on/off without changing it
router.patch("/:id/share", requireAuth, requireAdmin, async (req, res) => {
  const { enabled } = req.body;
  try {
    const campaign = await assertCanManageCampaign(req, res, parseInt(req.params.id));
    if (!campaign) return;

    const updated = await prisma.campaign.update({
      where: { id: campaign.id },
      data: {
        // If turning sharing on but no token exists yet (never generated), create one.
        shareToken: enabled && !campaign.shareToken ? generateShareToken() : undefined,
        shareEnabled: Boolean(enabled),
      },
    });
    res.json(mapShareStatus(updated));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// PATCH /api/campaigns/:id/feedback — turn the "Feedback" box (shown on each
// promotion's public share page) on/off for this campaign's public link.
// Independent of shareEnabled — this only decides whether the feedback box
// itself is visible, not whether the public link works at all.
router.patch("/:id/feedback", requireAuth, requireAdmin, async (req, res) => {
  const { enabled } = req.body;
  try {
    const campaign = await assertCanManageCampaign(req, res, parseInt(req.params.id));
    if (!campaign) return;

    const updated = await prisma.campaign.update({
      where: { id: campaign.id },
      data: { feedbackEnabled: Boolean(enabled) },
    });
    res.json(mapShareStatus(updated));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// DELETE /api/campaigns/:id/share — revoke the public link entirely (old link stops working forever)
router.delete("/:id/share", requireAuth, requireAdmin, async (req, res) => {
  try {
    const campaign = await assertCanManageCampaign(req, res, parseInt(req.params.id));
    if (!campaign) return;

    const updated = await prisma.campaign.update({
      where: { id: campaign.id },
      data: { shareToken: null, shareEnabled: false },
    });
    res.json(mapShareStatus(updated));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// PATCH /api/campaigns/:id/promotions-order — drag-and-drop reorder.
// Body: { promotionIds: [id, id, id, ...] } — every promotion currently
// linked to this campaign, in the new desired order. Admin/super_admin only
// (same access rule as everything else that manages this campaign).
router.patch("/:id/promotions-order", requireAuth, requireAdmin, async (req, res) => {
  const { promotionIds } = req.body;
  try {
    const campaign = await assertCanManageCampaign(req, res, parseInt(req.params.id));
    if (!campaign) return;

    if (!Array.isArray(promotionIds) || !promotionIds.length) {
      return res.status(400).json({ error: "promotionIds (non-empty array) required" });
    }

    // Every id must belong to THIS campaign — reject partial lists or ids
    // from somewhere else, so one bad request can't scramble another
    // campaign's order or silently drop a promotion from the list.
    const existing = await prisma.promotion.findMany({
      where: { campaignId: campaign.id },
      select: { id: true },
    });
    const existingIds = new Set(existing.map((p) => p.id));
    const incomingIds = promotionIds.map((id) => parseInt(id));
    const sameSet = incomingIds.length === existingIds.size && incomingIds.every((id) => existingIds.has(id));
    if (!sameSet) {
      return res.status(400).json({ error: "promotionIds must match exactly this campaign's current promotions" });
    }

    await prisma.$transaction(
      incomingIds.map((id, index) =>
        prisma.promotion.update({ where: { id }, data: { sortOrder: index } })
      )
    );

    res.json({ campaignId: campaign.id, promotionIds: incomingIds });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;