const nodemailer = require("nodemailer");

const SMTP_HOST   = process.env.SMTP_HOST || "";
const SMTP_PORT   = Number(process.env.SMTP_PORT || 587);
const SMTP_SECURE = process.env.SMTP_SECURE === "true";
const SMTP_USER   = process.env.SMTP_USER || "";
const SMTP_PASS   = process.env.SMTP_PASS || "";

const GMAIL_USER          = process.env.GMAIL_USER || "";
const GMAIL_CLIENT_ID     = process.env.GMAIL_CLIENT_ID || "";
const GMAIL_CLIENT_SECRET = process.env.GMAIL_CLIENT_SECRET || "";
const GMAIL_REFRESH_TOKEN = process.env.GMAIL_REFRESH_TOKEN || "";

// IMPORTANT: the "from" address MUST match the authenticated account
// (SMTP_USER or GMAIL_USER) — Gmail rejects/silently drops mail otherwise.
const FROM_EMAIL  = SMTP_USER || GMAIL_USER || "no-reply@reviewDesk.com";
const FROM_NAME   = "ReviewDesk";

let transporter = null;
let transportMode = "none";

if (SMTP_HOST && SMTP_USER && SMTP_PASS) {
  transportMode = "smtp";
  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_SECURE,
    auth: { user: SMTP_USER, pass: SMTP_PASS },
  });
} else if (GMAIL_USER && GMAIL_CLIENT_ID && GMAIL_CLIENT_SECRET && GMAIL_REFRESH_TOKEN) {
  transportMode = "gmail-oauth2";
  transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      type: "OAuth2",
      user: GMAIL_USER,
      clientId: GMAIL_CLIENT_ID,
      clientSecret: GMAIL_CLIENT_SECRET,
      refreshToken: GMAIL_REFRESH_TOKEN,
    },
  });
}

console.log(`[MAIL] Transport mode: ${transportMode} | From: ${FROM_EMAIL}`);

async function sendEmail({ to, subject, html, text }) {
  if (!to) {
    console.log("[MAIL] Skipped — no recipient email provided.");
    return;
  }

  if (!transporter) {
    console.log("[MAIL:DEV] SMTP/Gmail not configured yet — email NOT actually sent.");
    console.log("[MAIL:DEV] To:", to, "| Subject:", subject);
    // Never log the body: welcome e-mails contain the new user's password.
    console.log(`[MAIL:DEV] Body omitted from logs (${(text || html || "").length} chars).`);
    return;
  }

  try {
    const info = await transporter.sendMail({
      from: `"${FROM_NAME}" <${FROM_EMAIL}>`,
      to,
      subject,
      html,
      text,
    });
    console.log("[MAIL] Sent successfully to", to, "| messageId:", info.messageId);
  } catch (err) {
    console.error("[MAIL] Failed to send email to", to, "-", err.message);
  }
}

module.exports = { sendEmail };