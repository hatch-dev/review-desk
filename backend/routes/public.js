const router = require("express").Router();
const prisma = require("../db/prisma");

function mapPublicPromotion(p) {
  return {
    id: p.id,
    campaignId: p.campaignId,
    title: p.title,
    type: p.type?.name || null,
    scheduledDate: p.scheduledDate,
    status: p.status.replace("_", " "),
    description: p.description || "",
    subjectLine: p.subjectLine || "",
    // Email-campaign fields (empty strings for social / legacy promotions)
    mainContent: p.mainContent || "",
    previewText: p.previewText || "",
    senderName: p.senderName || "",
    senderEmail: p.senderEmail || "",
    scheduledTime: p.scheduledTime || "",
    captions: p.captions || [],
    currentVersionId: p.currentVersionId || null,
    createdAt: p.createdAt,
  };
}

function mapPublicVersion(v) {
  return {
    id: v.id,
    version: v.version,
    label: v.label,
    fileName: v.fileName,
    fileType: v.fileType,
    url: v.url || null,
    htmlCode: v.htmlCode || "",
    caption: v.caption || "",
    uploadedAt: v.uploadedAt,
  };
}

// GET /api/public/campaigns/:token
// Returns the campaign + its promotions (view-only). No auth required.
router.get("/campaigns/:token", async (req, res) => {
  try {
    const { token } = req.params;
    if (!token) return res.status(400).json({ error: "Token required" });

    const campaign = await prisma.campaign.findFirst({
      where: { shareToken: token, shareEnabled: true },
      include: {
        project: { select: { name: true, client: true } },
        promotions: { include: { type: true }, orderBy: [{ sortOrder: "asc" }, { scheduledDate: "asc" }] },
      },
    });

    if (!campaign) {
      return res.status(404).json({ error: "This share link is invalid, expired, or has been turned off." });
    }

    res.json({
      id: campaign.id,
      name: campaign.name,
      description: campaign.description || "",
      objective: campaign.objective ? campaign.objective.replace("_", " ") : null,
      status: campaign.status,
      startDate: campaign.startDate,
      endDate: campaign.endDate,
      projectName: campaign.project?.name || "",
      clientName: campaign.project?.client || "",
      feedbackEnabled: campaign.feedbackEnabled,
      promotions: campaign.promotions.map(mapPublicPromotion),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// GET /api/public/promotions/:id?token=xxx
// Returns one promotion + its creative versions (view-only). No auth required.
// The token must match the shareToken of the campaign this promotion belongs to.
router.get("/promotions/:id", async (req, res) => {
  try {
    const { token } = req.query;
    const promotionId = parseInt(req.params.id);
    if (!token) return res.status(400).json({ error: "Token required" });
    if (!promotionId) return res.status(400).json({ error: "Invalid promotion id" });

    const promotion = await prisma.promotion.findUnique({
      where: { id: promotionId },
      include: {
        type: true,
        campaign: { include: { project: true } },
        versions: { orderBy: { version: "asc" } },
      },
    });

    const campaign = promotion?.campaign;
    if (!promotion || !campaign || campaign.shareToken !== token || !campaign.shareEnabled) {
      return res.status(404).json({ error: "This promotion isn't available via this share link." });
    }

    const project = campaign.project;

    res.json({
      ...mapPublicPromotion(promotion),
      campaignName: campaign.name,
      // Same branding shown in the logged-in preview: the client's display
      // name/logo, falling back to the campaign name when a promotion has
      // no linked project (shouldn't normally happen, but stay defensive).
      companyName: project?.client || campaign.name,
      // The project's own logo (if set for this project) takes priority;
      // otherwise fall back to the client's logo, same as the logged-in preview.
      companyLogo: project?.logo || project?.companyLogo || null,
      // Same seed the private preview uses for its "N followers" count, so
      // the public link shows an identical, consistent number.
      followerSeed: project?.clientId || project?.id || promotion.projectId,
      // Whether this campaign's public link shows the "Feedback" box.
      feedbackEnabled: campaign.feedbackEnabled,
      versions: promotion.versions.map(mapPublicVersion),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// GET /api/public/promotion-share/:token
// Standalone single-promotion share link — independent of the campaign's
// own share link. Looks the promotion up by ITS OWN shareToken (not the
// campaign's), so an admin can share just one promotion without exposing
// the rest of the campaign. No auth required.
router.get("/promotion-share/:token", async (req, res) => {
  try {
    const { token } = req.params;
    if (!token) return res.status(400).json({ error: "Token required" });

    const promotion = await prisma.promotion.findFirst({
      where: { shareToken: token, shareEnabled: true },
      include: {
        type: true,
        campaign: true,
        project: true, // promotion.projectId always exists, even without a campaign
        versions: { orderBy: { version: "asc" } },
      },
    });

    if (!promotion) {
      return res.status(404).json({ error: "This share link is invalid, expired, or has been turned off." });
    }

    const campaign = promotion.campaign;
    const project = promotion.project;

    res.json({
      ...mapPublicPromotion(promotion),
      campaignName: campaign?.name || "",
      // Same branding shown in the logged-in preview / campaign share link.
      companyName: project?.client || campaign?.name || "Review Desk",
      companyLogo: project?.logo || project?.companyLogo || null,
      followerSeed: project?.clientId || project?.id || promotion.projectId,
      // This standalone share link is independent of the campaign's own
      // share settings — it uses the promotion's OWN feedback toggle.
      feedbackEnabled: promotion.feedbackEnabled,
      versions: promotion.versions.map(mapPublicVersion),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

function mapPublicPrototype(p) {
  return {
    id: p.id,
    name: p.name,
    description: p.description || "",
    versionLabel: p.currentVersionLabel || "",
    type: p.type,
    htmlCode: p.htmlCode || "",
    externalUrl: p.externalUrl || "",
    fileUrl: p.fileUrl || "",
    thumbnailUrl: p.thumbnailUrl || "",
    status: p.status,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

// GET /api/public/prototype-share/:token
// Standalone single-prototype share link — looks the prototype up by its
// own shareToken. Returns only the CURRENT/live content (no history, no
// comments) — strictly view-only, no auth required.
router.get("/prototype-share/:token", async (req, res) => {
  try {
    const { token } = req.params;
    if (!token) return res.status(400).json({ error: "Token required" });

    const prototype = await prisma.prototype.findFirst({
      where: { shareToken: token, shareEnabled: true },
      include: { client: { select: { name: true } } },
    });

    if (!prototype) {
      return res.status(404).json({ error: "This share link is invalid, expired, or has been turned off." });
    }

    res.json({
      ...mapPublicPrototype(prototype),
      clientName: prototype.client?.name || "",
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;