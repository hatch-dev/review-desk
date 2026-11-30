const { Router } = require("express");
const prisma = require("../db/prisma");
const { requireAuth } = require("../middleware/auth");
const { notify, getAssignedAdminAndSuperAdmins } = require("../lib/notify");
const scope = require("../lib/scope");

const commentsRouter = Router();

// Comments belong to a promotion, so a user may only read/write/delete them
// when they can see that promotion. Without this, any logged-in user could
// read or post on another client's promotion just by changing promotionId.
const canAccessPromotion = (user, promotionId) => scope.canAccessPromotion(prisma, user, promotionId);

function mapComment(c) {
  return {
    id: c.id,
    promotionId: c.promotionId,
    authorId: c.authorId,
    author: c.author,
    role: c.role,
    body: c.body,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

// GET /api/comments?promotionId=xxx
commentsRouter.get("/", requireAuth, async (req, res) => {
  const { promotionId } = req.query;
  if (!promotionId) return res.status(400).json({ error: "promotionId required" });
  const id = Number(promotionId);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "promotionId must be a number" });
  try {
    if (!(await canAccessPromotion(req.user, id))) return res.status(403).json({ error: "Access denied" });
    const comments = await prisma.comment.findMany({
      where: { promotionId: id },
      orderBy: { createdAt: "asc" },
    });
    res.json(comments.map(mapComment));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// POST /api/comments
commentsRouter.post("/", requireAuth, async (req, res) => {
  const { promotionId, body, silent } = req.body;
  if (!promotionId || !body) return res.status(400).json({ error: "promotionId and body required" });
  const id = Number(promotionId);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "promotionId must be a number" });
  try {
    if (!(await canAccessPromotion(req.user, id))) return res.status(403).json({ error: "Access denied" });
    const comment = await prisma.comment.create({
      data: {
        promotionId: id,
        body,
        author: req.user.name,
        authorId: req.user.id,
        role: req.user.role,
      },
    });
    res.status(201).json(mapComment(comment));

    // silent=true means this is a system-generated action note (e.g. "Sent this
    // promotion for approval.") auto-posted alongside a status change — the status
    // change itself already sends the relevant email, so skip the duplicate
    // "new comment" notification here. Real user-typed comments still notify.
    if (silent) return;

    // Notify the other side of the conversation.
    try {
      const promotion = await prisma.promotion.findUnique({
        where: { id: comment.promotionId },
        include: { campaign: { include: { project: true } } },
      });
      if (promotion) {
        const project = promotion.campaign?.project;
        if (req.user.role === "client") {
          const { recipients } = await getAssignedAdminAndSuperAdmins(promotion.campaign?.projectId);
          notify({
            recipients,
            type: "comment_added",
            title: "New client comment",
            message: `${req.user.name} commented on "${promotion.title}".`,
            commentBody: comment.body, 
            promotionId: promotion.id,
            projectId: promotion.campaign?.projectId,
            link: `/promotions/${promotion.id}`,
          });
        } else {
          console.log("[DEBUG] Comment by:", req.user.role, req.user.email);
          console.log("[DEBUG] Promotion's project:", project?.id, project?.name);
          console.log("[DEBUG] project.clientUsers:", project?.clientUsers);
          if (project?.clientUsers?.length) {
            notify({
              recipients: project.clientUsers.map((email) => ({ email, role: "client" })),
              type: "comment_added",
              title: "New comment on your promotion",
              message: `${req.user.name} commented on "${promotion.title}".`,
              commentBody: comment.body,
              promotionId: promotion.id,
              projectId: project.id,
              link: `/promotions/${promotion.id}`,
            });
          }
        }
      }
    } catch (notifyErr) {
      console.error("[notify] comment_added failed:", notifyErr.message);
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// PUT /api/comments/:id  (edit own comment)
commentsRouter.put("/:id", requireAuth, async (req, res) => {
  const { body } = req.body;
  if (!body?.trim()) return res.status(400).json({ error: "body required" });

  try {
    const comment = await prisma.comment.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!comment) return res.status(404).json({ error: "Comment not found" });

    // Allow: own comment (by authorId) OR super_admin
    const isOwn = comment.authorId === req.user.id;
    const isSuperAdmin = req.user.role === "super_admin";

    if (!isOwn && !isSuperAdmin) {
      return res.status(403).json({ error: "You can only edit your own comments" });
    }
    if (!(await canAccessPromotion(req.user, comment.promotionId))) {
      return res.status(403).json({ error: "Access denied" });
    }

    const updated = await prisma.comment.update({
      where: { id: parseInt(req.params.id) },
      data: { body: body.trim() },
    });
    res.json(mapComment(updated));
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Comment not found" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// DELETE /api/comments/:id
commentsRouter.delete("/:id", requireAuth, async (req, res) => {
  try {
    const comment = await prisma.comment.findUnique({ where: { id: parseInt(req.params.id) } });
    if (!comment) return res.status(404).json({ error: "Comment not found" });

    // Allow: own comment OR admin/super_admin
    const isOwn = comment.authorId === req.user.id;
    const isAdmin = ["admin", "super_admin"].includes(req.user.role);

    if (!isOwn && !isAdmin) {
      return res.status(403).json({ error: "Cannot delete this comment" });
    }
    // An admin may only moderate comments on promotions they manage.
    if (!(await canAccessPromotion(req.user, comment.promotionId))) {
      return res.status(403).json({ error: "Access denied" });
    }

    await prisma.comment.delete({ where: { id: parseInt(req.params.id) } });
    res.json({ success: true });
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Comment not found" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = commentsRouter;