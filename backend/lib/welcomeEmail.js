const { sendEmail } = require("./mailer");

// TODO: this still points at the old Review Desk logo asset in S3 — swap
// in the new Review Desk logo URL once it's uploaded to the bucket.
const LOGO_URL = "https://review-desk.s3.us-east-1.amazonaws.com/logos/review-desk-whitebg.png";
const APP_URL = (process.env.CLIENT_URL || "http://localhost:5173").replace(/\/$/, "");
const LOGIN_URL = `${APP_URL}/review-desk/login`;

const BRAND       = "#028da7";
const BRAND_LIGHT = "#7fdff0"; 
const BRAND_BG    = "#eef0fc"; 

function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function roleLabel(role) {
  if (role === "super_admin") return "Super Admin";
  if (role === "admin") return "Admin";
  if (role === "client") return "Client";
  return "User";
}

function buildWelcomeEmailHtml({ name, email, password, role }) {
  const safeName = escapeHtml(name || "there");
  const safeEmail = escapeHtml(email || "");
  const safeRole = escapeHtml(roleLabel(role));
  const safePassword = escapeHtml(password || "");

  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:40px 0;font-family:'Inter',Arial,sans-serif;">
  <tr>
    <td align="center">
      <table role="presentation" width="500" cellpadding="0" cellspacing="0" style="width:500px;max-width:500px;background:#ffffff;border-radius:16px;box-shadow:0 4px 24px rgba(31,40,157,0.12);overflow:hidden;border: 1px solid #3f51b547;; ">

        <!-- Header band -->
        <tr>
          <td style="padding:30px;text-align:center; border-bottom: 1px solid #028da7;">
            <img src="${LOGO_URL}" width="150" alt="ReviewDesk" style="display:block;margin:0 auto;height:auto;" />
          </td>
        </tr>

        <!-- Body -->
        <tr>
          <td style="padding:36px 34px 8px;text-align:center;">
            <p style="margin:0 0 8px;font-size:14px;letter-spacing:1px;text-transform:uppercase;color:${BRAND};font-weight:600;">Welcome to Review Desk</p>
            <h1 style="margin:0 0 6px;font-size:20px;line-height:32px;color:#0c1b33;font-weight:700;">Hi ${safeName}, your account is ready.</h1>
            <p style="margin:0 0 26px;font-size:14px;line-height:24px;color:#5b6472;">
              An account has been created for you on <strong>Review Desk</strong> as a <strong style="color:#1f289dfa;">${safeRole}</strong>. You can now sign in and start managing your projects, campaigns, reviews, and team collaboration in one place.
            </p>
          </td>
        </tr>

        <!-- Credentials card -->
        <tr>
          <td style="padding:0 34px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND_BG};border-radius:12px;">
              <tr>
                <td style="padding:20px 22px;">
                  <p style="margin:0 0 12px;font-size:12px; text-transform:uppercase;color:${BRAND};font-weight:700;">Your Account Details</p>
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                    <tr>
                      <td style="padding:8px 0;font-size:13px;color:#7a8699;width:110px;">Email</td>
                      <td style="padding:8px 0;font-size:14px;color:#0c1b33;font-weight:600;">${safeEmail}</td>
                    </tr>
                    <tr>
                      <td style="padding:8px 0;font-size:13px;color:#7a8699;">Password</td>
                      <td style="padding:8px 0;font-size:14px;color:#0c1b33;font-weight:600;">${safePassword}</td>
                    </tr>
                    <tr>
                      
                    </tr>
                  </table>
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <!-- CTA -->
        <tr>
          <td style="padding:28px 34px 36px;text-align:center;">
            <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto;width:100%;">
              <tr>
                <td style="border-radius:10px;background:${BRAND};">
                  <a href="${LOGIN_URL}"
                     style="display:block;width:100%;height:50px;line-height:50px;
                            border-radius:10px;background:${BRAND};color:#ffffff;
                            font-family:'Inter',Arial,sans-serif;font-weight:600;font-size:16px;
                            text-decoration:none;text-align:center;">
                    Access Your Dashboard &rarr;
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
 * Sends the welcome email to a newly created Admin / Client / Super Admin.
 */
async function sendWelcomeEmail({ name, email, password, role }) {
  try {
    await sendEmail({
      to: email,
      subject: "Welcome to Review Desk — Your account details",
      html: buildWelcomeEmailHtml({ name, email, password, role }),
      text: `Hi ${name},\n\nYour Review Desk account has been created.\n\nEmail: ${email}\nPassword: ${password}\nRole: ${roleLabel(role)}\n\nLog in here: ${LOGIN_URL}`,
    });
  } catch (err) {
    console.error("[welcomeEmail] Failed to send welcome email to", email, "-", err.message);
  }
}

module.exports = { sendWelcomeEmail, buildWelcomeEmailHtml };