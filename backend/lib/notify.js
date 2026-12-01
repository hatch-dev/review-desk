const prisma = require("../db/prisma");
const { sendEmail } = require("./mailer");
const { getIO } = require("../socket");
const { commentToEmailHtml, commentToPlainText } = require("./commentFormat");
const APP_URL = (process.env.CLIENT_URL || "http://localhost:5173").replace(/\/$/, "");
// NOTE: this must be a PNG/JPG, not an SVG 
const LOGO_URL = "https://review-desk.s3.us-east-1.amazonaws.com/logos/review-desk-whitebg.png";

function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderMessageHtml(message) {
  const match = String(message || "").match(/^(.*?)"([^"]+)"(.*)$/s);
  if (!match) return escapeHtml(message);
  const [, before, quoted, after] = match;
  return `${escapeHtml(before)}&ldquo;<strong style="font-weight:600;">${escapeHtml(quoted)}</strong>&rdquo;${escapeHtml(after)}`;
}

// Renders the label/value detail rows (Campaign, Status, Scheduled Date, etc.)
function buildDetailsHtml(details = []) {
  const rows = (details || []).filter(d => d && d.value !== undefined && d.value !== null && d.value !== "");
  if (!rows.length) return "";
  const rowsHtml = rows.map(d => `
                    <tr>
                      <td style="padding:6px 10px 6px 0;font-size:13px;color:#7a8699;white-space:nowrap;">${escapeHtml(d.label)}</td>
                      <td style="padding:6px 0;font-size:14px;color:#0c1b33;font-weight:600;">${escapeHtml(String(d.value))}</td>
                    </tr>`).join("");
  return `
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 0;background:#F4F5F7;border-radius:10px;">
              <tr>
                <td style="padding:14px 18px;text-align:left;">
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rowsHtml}</table>
                </td>
              </tr>
            </table>`;
}

// Renders the "Comment" callout — ONLY when there's an actual comment.
// Rich-text comments are re-rendered through a strict allow-list (bold,
// italic, lists, safe links …) instead of being escaped into literal tags;
// legacy plain-text comments are escaped exactly as before.
function buildCommentHtml(commentBody) {
  if (!commentBody) return "";
  const commentHtml = commentToEmailHtml(commentBody);
  return `
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 0;">
                <tr>
                  <td style="background:#F4F5F7;border-left:3px solid #028da7;border-radius:0 8px 8px 0;padding:14px 16px;text-align:left;">
                    <div style="font-family:'Inter',Arial,sans-serif;font-size:12px;color:#1a1a1a;margin-bottom:4px; font-weight:500;">Comment</div>
                    <div style="font-family:'Inter',Arial,sans-serif;font-size:16px;line-height:22px;color:#1a1a1a; font-weight:500;">
                      ${commentHtml}
                    </div>
                  </td>
                </tr>
              </table>`;
}

//Email template
function buildEmailHtml({ message, url, commentBody = "", details = [], buttonLabel = "Open in Review Desk" }) {
  const messageHtml = renderMessageHtml(message);
  const detailsBlock = buildDetailsHtml(details);
  const commentBlock = buildCommentHtml(commentBody);

  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:24px 0;">
  <tr>
    <td align="center">
      <table role="presentation" width="387" cellpadding="0" cellspacing="0" style="width:600px;max-width:600px;background:#ffffff; border-radius:15px; box-shadow:0 2px 10px rgba(0,0,0,0.25); border:1px solid #e9eef6;">
        <tr>
          <td style="padding:35px 30px;text-align:center;">
          <img src="${LOGO_URL}" width="200" height="auto"
            alt="ReviewDesk Logo" style="display:block;margin:10px auto 45px;"/>
            <p style="margin:5px 0 0px 0;font-family:'Inter',Arial,sans-serif;font-weight:500;font-size:18px;line-height:28px;color:#000000;">
              ${messageHtml}
            </p>
            ${detailsBlock}
            ${commentBlock}
            <table role="presentation" cellpadding="0" cellspacing="0" style="margin:25px auto 25px;">
              <tr>
                <td style="border-radius:10px;background:#028da7;">
                  <a href="${url}"
                     style="display:inline-block;width:220px;height:50px;line-height:50px;
                            border-radius:10px;background:#028da7;color:#ffffff;
                            font-family:'Inter',Arial,sans-serif;font-weight:600;font-size:16px;
                            text-decoration:none;text-align:center;">
                    ${escapeHtml(buttonLabel)}
                  </a>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>`;
}

/**
 * recipients: [{ email, role }]
 * details: [{ label, value }] 
 */
async function notify({ recipients, type, title, message, commentBody = "", details = [], promotionId = null, projectId = null, link = "", sendEmail: sendEmailFlag = true, forceEmail = false }) {
  try {
    const seen = new Set();
    const unique = (recipients || []).filter((r) => {
      if (!r?.email || seen.has(r.email)) return false;
      seen.add(r.email);
      return true;
    });
    console.log(`[notify] type=${type} forceEmail=${forceEmail} sendEmailFlag=${sendEmailFlag} recipients=${unique.map(r => r.email).join(", ") || "(none)"}`);
    if (!unique.length) {
      console.log("[notify] No valid recipients — nothing to do.");
      return;
    }

    // Notification "OFF" only mutes the email 
    let emailDisabled = new Set();
    if (!forceEmail) {
      const prefs = await prisma.user.findMany({
        where: { email: { in: unique.map((r) => r.email) } },
        select: { email: true, notificationsEnabled: true },
      });
      emailDisabled = new Set(prefs.filter((u) => !u.notificationsEnabled).map((u) => u.email));
    } else {
      console.log("[notify] forceEmail=true — ignoring recipients' email-notification preference.");
    }

    // create() per recipient (instead of createMany) so we get back each row's id/createdAt for the socket emit
    const created = await Promise.all(
      unique.map((r) =>
        prisma.notification.create({
          data: {
            recipientEmail: r.email,
            recipientRole: r.role,
            type,
            title,
            message,
            promotionId,
            projectId,
          },
        })
      )
    );

    created.forEach((n) => {
      try {
        getIO().to(n.recipientEmail).emit("notification:new", {
          id: n.id,
          type: n.type,
          title: n.title,
          message: n.message,
          promotionId: n.promotionId,
          projectId: n.projectId,
          isRead: n.isRead,
          createdAt: n.createdAt,
        });
      } catch (e) {
        console.error("[socket] emit failed:", e.message);
      }
    });

    // sendEmail=false lets callers (e.g. campaign/promotion creation) create the
    // in-app bell notification above without firing an email
    if (!sendEmailFlag) {
      console.log("[notify] sendEmail=false — in-app notification created, email intentionally skipped.");
      return;
    }

    const url = link ? `${APP_URL}/review-desk${link}` : APP_URL;
    const emailRecipients = unique.filter((r) => !emailDisabled.has(r.email));
    console.log(`[notify] sending email to ${emailRecipients.length}/${unique.length} recipient(s): ${emailRecipients.map(r => r.email).join(", ") || "(none)"}`);
    if (!emailRecipients.length) {
      console.log("[notify] All recipients have email notifications disabled — skipping send.");
      return;
    }
    await Promise.all(
      emailRecipients.map((r) =>
        sendEmail({
          to: r.email,
          subject: title,
          html: buildEmailHtml({ message, url, commentBody, details }),
          text: commentBody ? `${message}\n\n"${commentToPlainText(commentBody)}"\n\n${url}` : `${message}\n\n${url}`,
        })
      )
    );
  } catch (err) {
    console.error("[notify] failed:", err);
  }
}

/**
 * Returns { project, recipients }
 */
async function getAssignedAdminAndSuperAdmins(projectId) {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  const recipients = [];

  if (project?.adminId) {
    const admin = await prisma.user.findUnique({ where: { id: project.adminId } });
    if (admin) recipients.push({ email: admin.email, role: "admin" });
  }

  const superAdmins = await prisma.user.findMany({ where: { role: "super_admin" } });
  superAdmins.forEach((s) => recipients.push({ email: s.email, role: "super_admin" }));

  return { project, recipients };
}

module.exports = { notify, getAssignedAdminAndSuperAdmins, buildEmailHtml };