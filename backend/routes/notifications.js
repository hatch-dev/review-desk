const { Router } = require("express");
const prisma = require("../db/prisma");
const { requireAuth } = require("../middleware/auth");

const router = Router();

function mapNotification(n) {
  return {
    id: n.id,
    type: n.type,
    title: n.title,
    message: n.message,
    promotionId: n.promotionId,
    projectId: n.projectId,
    isRead: n.isRead,
    createdAt: n.createdAt,
  };
}

// GET /api/notifications  -> latest 50 for the logged in user
router.get("/", requireAuth, async (req, res) => {
  try {
    const notifications = await prisma.notification.findMany({
      where: { recipientEmail: req.user.email },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    res.json(notifications.map(mapNotification));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// GET /api/notifications/unread-count
router.get("/unread-count", requireAuth, async (req, res) => {
  try {
    const count = await prisma.notification.count({
      where: { recipientEmail: req.user.email, isRead: false },
    });
    res.json({ count });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// PATCH /api/notifications/:id/read
router.patch("/:id/read", requireAuth, async (req, res) => {
  try {
    const n = await prisma.notification.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!n || n.recipientEmail !== req.user.email) {
      return res.status(404).json({ error: "Notification not found" });
    }
    const updated = await prisma.notification.update({
      where: { id: n.id },
      data: { isRead: true },
    });
    res.json(mapNotification(updated));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// PATCH /api/notifications/read-by-promotion/:promotionId
// Marks every unread notification tied to a promotion as read for the logged in user.
// Used when a client opens/reviews a promotion, so the bell count drops automatically.
router.patch("/read-by-promotion/:promotionId", requireAuth, async (req, res) => {
  try {
    const promotionId = parseInt(req.params.promotionId);
    if (!promotionId) return res.status(400).json({ error: "Invalid promotion id" });

    const result = await prisma.notification.updateMany({
      where: {
        recipientEmail: req.user.email,
        promotionId,
        isRead: false,
      },
      data: { isRead: true },
    });
    res.json({ success: true, count: result.count });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// PATCH /api/notifications/read-all
router.patch("/read-all", requireAuth, async (req, res) => {
  try {
    await prisma.notification.updateMany({
      where: { recipientEmail: req.user.email, isRead: false },
      data: { isRead: true },
    });
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;