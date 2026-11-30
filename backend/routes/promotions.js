const router = require("express").Router();
const crypto = require("crypto");
const prisma = require("../db/prisma");
const { requireAuth, requireAdmin } = require("../middleware/auth");
const { notify, getAssignedAdminAndSuperAdmins } = require("../lib/notify");
const { canAccessProject, projectRelationScope } = require("../lib/scope");

function generateShareToken() {
  return crypto.randomBytes(24).toString("hex"); // 48-char unguessable token
}

function mapShareStatus(p) {
  return {
    promotionId: p.id,
    shareEnabled: p.shareEnabled,
    shareToken: p.shareEnabled ? p.shareToken : null,
    feedbackEnabled: p.feedbackEnabled,
  };
}

// Shared guard used by all /:id/share routes below — only admins that
// manage this promotion's project (or a super_admin) may view/change sharing.
async function assertCanManagePromotion(req, res, promotionId) {
  const promotion = await prisma.promotion.findUnique({ where: { id: promotionId } });
  if (!promotion) {
    res.status(404).json({ error: "Promotion not found" });
    return null;
  }
  if (req.user.role === "admin" && !(await canAccessProject(prisma, req.user, promotion.projectId))) {
    res.status(403).json({ error: "You don't manage this project's client" });
    return null;
  }
  return promotion;
}

function mapPromotion(p) {
  // Project always follows the parent campaign when one is set — the
  // promotion's own project_id column is a fallback for campaign-less
  // promotions only, never a manually chosen/independent value.
  const effectiveProjectId = p.campaign?.projectId ?? p.projectId;
  return {
    id: p.id,
    campaignId: p.campaignId,
    projectId: effectiveProjectId,
    title: p.title,
    type: p.typeId,
    scheduledDate: p.scheduledDate,
    status: p.status.replace("_", " "),
    description: p.description || "",
    subjectLine: p.subjectLine || "",
    contactList: p.contactList || "",
    mainContent: p.mainContent || "",
    previewText: p.previewText || "",
    senderName: p.senderName || "",
    senderEmail: p.senderEmail || "",
    scheduledTime: p.scheduledTime || "",
    captions: p.captions || [],
    currentVersionId: p.currentVersionId || null,
    sortOrder: p.sortOrder,
    createdAt: p.createdAt,
    linkedInPageUrn: p.linkedInPageUrn || null,
    linkedInPostUrn: p.linkedInPostUrn || null,
    linkedInPostStatus: p.linkedInPostStatus || null,
    // Read-only — only the Instagram publish flow itself ever writes these.
    instagramAccountId: p.instagramAccountId || null,
    instagramPostId: p.instagramPostId || null,
    instagramPostStatus: p.instagramPostStatus || null,
    instagramPostedAt: p.instagramPostedAt || null,
    facebookPageId: p.facebookPageId || null,
    facebookPostId: p.facebookPostId || null,
    facebookPostStatus: p.facebookPostStatus || null,
    facebookPostedAt: p.facebookPostedAt || null,
    // Read-only — only the Twitter/X publish flow itself ever writes these.
    twitterAccountId: p.twitterAccountId || null,
    twitterPostId: p.twitterPostId || null,
    twitterPostStatus: p.twitterPostStatus || null,
    twitterPostedAt: p.twitterPostedAt || null,
  };
}

function toDbStatus(s) {
  return s.replace(" ", "_");
}

// ── Email-campaign fields ────────────────────────────────────────────────────
// Optional on every promotion. Social promotions simply never send them.
const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TIME_FORMAT = /^([01]\d|2[0-3]):[0-5]\d$/;

// Returns an error string if senderEmail / scheduledTime are present but malformed.
function validateEmailFields({ senderEmail, scheduledTime }) {
  const email = typeof senderEmail === "string" ? senderEmail.trim() : "";
  if (email && !EMAIL_FORMAT.test(email)) return "senderEmail must be a valid email address";
  const time = typeof scheduledTime === "string" ? scheduledTime.trim() : "";
  if (time && !TIME_FORMAT.test(time)) return "scheduledTime must be in HH:MM (24h) format";
  return null;
}

// Trimmed string or null (empty -> null).
function cleanOptional(v) {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

// For updates: undefined = "not sent, leave the stored value alone".
// This matters because the LinkedIn/Facebook publish flows PUT partial payloads.
function cleanOptionalForUpdate(v) {
  return v === undefined ? undefined : cleanOptional(v);
}

router.get("/", requireAuth, async (req, res) => {
  try {
    const { campaignId, projectId } = req.query;

    let where = {};
    if (campaignId) where.campaignId = parseInt(campaignId);
    if (projectId) where.projectId = parseInt(projectId);

    // Use the same project-access rules everywhere (owned client, additional
    // client managers, or an admin directly assigned to the project via
    // projectAdmins) instead of a narrower, one-off check.
    where.project = projectRelationScope(req.user);

    const promotions = await prisma.promotion.findMany({
      where,
      include: { campaign: true },
      // Manual drag-and-drop order first (meaningful within a campaign),
      // scheduledDate as the tiebreaker for promotions with no campaign
      // (or equal sort_order).
      orderBy: [{ sortOrder: "asc" }, { scheduledDate: "asc" }],
    });
    res.json(promotions.map(mapPromotion));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

router.get("/:id", requireAuth, async (req, res) => {
  try {
    const promotion = await prisma.promotion.findUnique({
      where: { id: parseInt(req.params.id) },
      include: { campaign: true },
    });
    if (!promotion) return res.status(404).json({ error: "Promotion not found" });

    const role = req.user.role;
    if (role === "admin") {
      const ok = await canAccessProject(prisma, req.user, promotion.projectId);
      if (!ok) return res.status(403).json({ error: "Access denied" });
    } else if (role !== "super_admin") {
      const project = await prisma.project.findUnique({ where: { id: promotion.projectId } });
      if (!project?.clientUsers?.includes(req.user.email)) {
        return res.status(403).json({ error: "Access denied" });
      }
    }

    res.json(mapPromotion(promotion));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

router.post("/", requireAuth, requireAdmin, async (req, res) => {
  const { campaignId, title, type, scheduledDate, status = "Draft",
    description, subjectLine, contactList, captions = [], linkedInPageUrn,
    mainContent, previewText, senderName, senderEmail, scheduledTime } = req.body;

  if (!campaignId || !title || !type || !scheduledDate)
    return res.status(400).json({ error: "campaignId, title, type, scheduledDate required" });

  const emailFieldError = validateEmailFields({ senderEmail, scheduledTime });
  if (emailFieldError) return res.status(400).json({ error: emailFieldError });

  try {
    const campaign = await prisma.campaign.findUnique({
      where: { id: parseInt(campaignId) },
      select: { projectId: true },
    });
    if (!campaign) return res.status(400).json({ error: "Invalid campaignId" });

    if (req.user.role === "admin" && !(await canAccessProject(prisma, req.user, campaign.projectId))) {
      return res.status(403).json({ error: "You don't manage this project's client" });
    }

    // New promotions land at the end of the campaign's list, not the front —
    // sortOrder defaults to 0 otherwise, which would jump them ahead of
    // everything already manually ordered.
    const last = await prisma.promotion.findFirst({
      where: { campaignId: parseInt(campaignId) },
      orderBy: { sortOrder: "desc" },
      select: { sortOrder: true },
    });
    const nextSortOrder = (last?.sortOrder ?? -1) + 1;

    const promotion = await prisma.promotion.create({
      data: {
        campaignId: parseInt(campaignId),
        projectId: campaign.projectId,   // 👈 yeh line add karni thi
        title: title.trim(),
        typeId: parseInt(type),
        scheduledDate: new Date(scheduledDate),
        status: toDbStatus(status),
        description: description?.trim() || "",
        subjectLine: subjectLine?.trim() || "",
        contactList: contactList?.trim() || "",
        mainContent: cleanOptional(mainContent),
        previewText: cleanOptional(previewText),
        senderName: cleanOptional(senderName),
        senderEmail: cleanOptional(senderEmail),
        scheduledTime: cleanOptional(scheduledTime),
        captions,
        sortOrder: nextSortOrder,
        linkedInPageUrn: linkedInPageUrn || null,
      },
    });
    res.status(201).json(mapPromotion(promotion));

    // Notify this campaign's project clients that a new promotion has been added.
    try {
      const campaign = await prisma.campaign.findUnique({
        where: { id: promotion.campaignId },
        include: { project: true },
      });
      const project = campaign?.project;
      if (project?.clientUsers?.length) {
        notify({
          recipients: project.clientUsers.map((email) => ({ email, role: "client" })),
          type: "promotion_created",
          title: "New promotion added",
          message: `${req.user.name} added a new promotion "${promotion.title}".`,
          promotionId: promotion.id,
          projectId: project.id,
          link: `/promotions/${promotion.id}`,
          details: [
            { label: "Campaign", value: campaign.name },
            { label: "Scheduled Date", value: new Date(promotion.scheduledDate).toLocaleDateString() },
            { label: "Status", value: promotion.status },
          ],
          sendEmail: false, // in-app bell only — email goes out when sent for approval
        });
      }
    } catch (notifyErr) {
      console.error("[notify] promotion_created failed:", notifyErr.message);
    }
  } catch (err) {
    if (err.code === "P2003") return res.status(400).json({ error: "Invalid campaignId" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

router.put("/:id", requireAuth, requireAdmin, async (req, res) => {
  const { title, type, scheduledDate, status, description,
    subjectLine, contactList, captions, currentVersionId, linkedInPageUrn, facebookPageId,
    mainContent, previewText, senderName, senderEmail, scheduledTime } = req.body;

  const emailFieldError = validateEmailFields({ senderEmail, scheduledTime });
  if (emailFieldError) return res.status(400).json({ error: emailFieldError });

  try {
    const existing = await prisma.promotion.findUnique({
      where: { id: parseInt(req.params.id) },
      include: { campaign: true },
    });
    if (!existing) return res.status(404).json({ error: "Promotion not found" });
    if (req.user.role === "admin" && !(await canAccessProject(prisma, req.user, existing.projectId))) {
      return res.status(403).json({ error: "You don't manage this project's client" });
    }

    const promotion = await prisma.promotion.update({
      where: { id: parseInt(req.params.id) },
      data: {
        title: title?.trim(),
        typeId: type ? parseInt(type) : undefined,
        scheduledDate: scheduledDate ? new Date(scheduledDate) : undefined,
        status: status ? toDbStatus(status) : undefined,
        description: description?.trim() || "",
        subjectLine: subjectLine?.trim() || "",
        contactList: contactList?.trim() || "",
        // Email-only fields: only touched when the request actually sends them, so
        // partial PUTs (LinkedIn/Facebook publish flows) never blank them.
        mainContent: cleanOptionalForUpdate(mainContent),
        previewText: cleanOptionalForUpdate(previewText),
        senderName: cleanOptionalForUpdate(senderName),
        senderEmail: cleanOptionalForUpdate(senderEmail),
        scheduledTime: cleanOptionalForUpdate(scheduledTime),
        captions: captions || [],
        currentVersionId: currentVersionId ? parseInt(currentVersionId) : null,
        linkedInPageUrn: linkedInPageUrn !== undefined ? (linkedInPageUrn || null) : undefined,
        facebookPageId: facebookPageId !== undefined ? (facebookPageId || null) : undefined,
        // self-heal: re-stamp from parent campaign every edit, never from client input
        projectId: existing.campaign ? existing.campaign.projectId : undefined,
      },
      include: { campaign: true },
    });
    res.json(mapPromotion(promotion));
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Promotion not found" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

router.patch("/:id/status", requireAuth, async (req, res) => {
  const allowed = ["Draft", "Pending Approval", "Approved", "Revision Required", "Published"];
  const { status } = req.body;
  if (!allowed.includes(status)) return res.status(400).json({ error: "Invalid status" });

  try {
    // Fetch current promotion to read existing captions
    const current = await prisma.promotion.findUnique({
      where: { id: parseInt(req.params.id) },
    });
    if (!current) return res.status(404).json({ error: "Promotion not found" });

    // When sending for approval or publishing, merge Caption 1 + Caption 2 into one
    let finalCaptions = current.captions;
    if (
      (status === "Pending Approval" || status === "Published") &&
      current.captions?.length > 1
    ) {
      finalCaptions = [current.captions.join("\n\n")];
    }

    const promotion = await prisma.promotion.update({
      where: { id: parseInt(req.params.id) },
      data: {
        status: toDbStatus(status),
        captions: finalCaptions,
      },
    });
    res.json(mapPromotion(promotion));

    // Client approved / requested changes -> notify assigned admin + all super admins.
    try {
      const campaign = await prisma.campaign.findUnique({ where: { id: promotion.campaignId } });
      const campaignProjectId = campaign?.projectId;

      if (req.user.role === "client" && (status === "Approved" || status === "Revision Required")) {
        const { recipients } = await getAssignedAdminAndSuperAdmins(campaignProjectId);
        const verb = status === "Approved" ? "approved" : "requested changes on";
        notify({
          recipients,
          type: status === "Approved" ? "promotion_approved" : "promotion_revision",
          title: `Promotion ${status}`,
          message: `${req.user.name} ${verb} the promotion "${promotion.title}".`,
          promotionId: promotion.id,
          projectId: campaignProjectId,
          link: `/promotions/${promotion.id}`,
          // Approval is a critical, time-sensitive email — always send it,
          // regardless of the recipient's email notification preference.
          forceEmail: status === "Approved",
        });
      } else if (["admin", "super_admin"].includes(req.user.role) && status === "Pending Approval") {
        const project = campaignProjectId && await prisma.project.findUnique({ where: { id: campaignProjectId } });
        if (project?.clientUsers?.length) {
          notify({
            recipients: project.clientUsers.map((email) => ({ email, role: "client" })),
            type: "promotion_pending_approval",
            title: "Promotion sent for approval",
            message: `${req.user.name} sent the promotion "${promotion.title}" for your approval. Please review and approve it.`,
            promotionId: promotion.id,
            projectId: campaignProjectId,
            link: `/promotions/${promotion.id}`,
            // Critical, time-sensitive email — always send, regardless of
            // the client's email notification preference.
            forceEmail: true,
          });
        }
      } else if (["admin", "super_admin"].includes(req.user.role) && status === "Published") {
        // Admin/super admin marked the promotion Published -> notify the client it's live.
        const project = campaignProjectId && await prisma.project.findUnique({ where: { id: campaignProjectId } });
        if (project?.clientUsers?.length) {
          notify({
            recipients: project.clientUsers.map((email) => ({ email, role: "client" })),
            type: "promotion_published",
            title: "Promotion published",
            message: `The promotion "${promotion.title}" has been published.`,
            promotionId: promotion.id,
            projectId: campaignProjectId,
            link: `/promotions/${promotion.id}`,
          });
        }
      }
    } catch (notifyErr) {
      console.error("[notify] status change failed:", notifyErr.message);
    }
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Promotion not found" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});
router.patch("/:id/version", requireAuth, async (req, res) => {
  const { currentVersionId } = req.body;
  try {
    const promotion = await prisma.promotion.update({
      where: { id: parseInt(req.params.id) },
      data: { currentVersionId: currentVersionId ? (currentVersionId) : null },
    });
    res.json(mapPromotion(promotion));
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Promotion not found" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

router.delete("/:id", requireAuth, requireAdmin, async (req, res) => {
  try {
    const existing = await prisma.promotion.findUnique({
      where: { id: parseInt(req.params.id) },
      include: { campaign: true },
    });
    if (!existing) return res.status(404).json({ error: "Promotion not found" });
    if (req.user.role === "admin" && !(await canAccessProject(prisma, req.user, existing.projectId))) {
      return res.status(403).json({ error: "You don't manage this project's client" });
    }
    await prisma.promotion.delete({ where: { id: parseInt(req.params.id) } });
    res.json({ success: true });
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Promotion not found" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ── Public link sharing (single promotion) ────────────────────────────────
// Same model as campaign sharing, scoped to one promotion:
//   1. Public link  (/share/promotion/:shareToken) — no login required,
//      strictly VIEW-ONLY access to just this one promotion.
//   2. Login-required link (/promotions/:id) — the normal in-app URL.
// These four routes manage the public link only — admin/super_admin only.

// GET /api/promotions/:id/share — current sharing status for this promotion
router.get("/:id/share", requireAuth, requireAdmin, async (req, res) => {
  try {
    const promotion = await assertCanManagePromotion(req, res, parseInt(req.params.id));
    if (!promotion) return;
    res.json(mapShareStatus(promotion));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// POST /api/promotions/:id/share — (re)generate the public link and turn sharing on
router.post("/:id/share", requireAuth, requireAdmin, async (req, res) => {
  try {
    const promotion = await assertCanManagePromotion(req, res, parseInt(req.params.id));
    if (!promotion) return;

    const updated = await prisma.promotion.update({
      where: { id: promotion.id },
      data: { shareToken: generateShareToken(), shareEnabled: true },
    });
    res.json(mapShareStatus(updated));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// PATCH /api/promotions/:id/share — turn the existing public link on/off without changing it
router.patch("/:id/share", requireAuth, requireAdmin, async (req, res) => {
  const { enabled } = req.body;
  try {
    const promotion = await assertCanManagePromotion(req, res, parseInt(req.params.id));
    if (!promotion) return;

    const updated = await prisma.promotion.update({
      where: { id: promotion.id },
      data: {
        // If turning sharing on but no token exists yet (never generated), create one.
        shareToken: enabled && !promotion.shareToken ? generateShareToken() : undefined,
        shareEnabled: Boolean(enabled),
      },
    });
    res.json(mapShareStatus(updated));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// PATCH /api/promotions/:id/feedback — turn the "Feedback" box (shown on
// this promotion's own standalone public share page) on/off. Independent of
// shareEnabled — this only decides whether the feedback box itself is
// visible, not whether the public link works at all.
router.patch("/:id/feedback", requireAuth, requireAdmin, async (req, res) => {
  const { enabled } = req.body;
  try {
    const promotion = await assertCanManagePromotion(req, res, parseInt(req.params.id));
    if (!promotion) return;

    const updated = await prisma.promotion.update({
      where: { id: promotion.id },
      data: { feedbackEnabled: Boolean(enabled) },
    });
    res.json(mapShareStatus(updated));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// DELETE /api/promotions/:id/share — revoke the public link entirely (old link stops working forever)
router.delete("/:id/share", requireAuth, requireAdmin, async (req, res) => {
  try {
    const promotion = await assertCanManagePromotion(req, res, parseInt(req.params.id));
    if (!promotion) return;

    const updated = await prisma.promotion.update({
      where: { id: promotion.id },
      data: { shareToken: null, shareEnabled: false },
    });
    res.json(mapShareStatus(updated));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;