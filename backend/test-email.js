require("dotenv").config();
const nodemailer = require("nodemailer");

const to = process.argv[2];
if (!to) {
  console.error("Usage: node test-email.js <recipient-email>");
  process.exit(1);
}

const SMTP_HOST = process.env.SMTP_HOST || "";
const SMTP_PORT = Number(process.env.SMTP_PORT || 587);
const SMTP_SECURE = process.env.SMTP_SECURE === "true";
const SMTP_USER = process.env.SMTP_USER || "";
const SMTP_PASS = process.env.SMTP_PASS || "";

const GMAIL_USER = process.env.GMAIL_USER || "";
const GMAIL_CLIENT_ID = process.env.GMAIL_CLIENT_ID || "";
const GMAIL_CLIENT_SECRET = process.env.GMAIL_CLIENT_SECRET || "";
const GMAIL_REFRESH_TOKEN = process.env.GMAIL_REFRESH_TOKEN || "";

console.log("---- .env values loaded (masked) ----");
console.log("cwd:", process.cwd());
console.log("SMTP_HOST:", SMTP_HOST || "(empty)");
console.log("GMAIL_USER:", GMAIL_USER || "(empty)");
console.log("GMAIL_CLIENT_ID:", GMAIL_CLIENT_ID ? GMAIL_CLIENT_ID.slice(0, 12) + "..." : "(empty)");
console.log("GMAIL_CLIENT_SECRET:", GMAIL_CLIENT_SECRET ? "set (" + GMAIL_CLIENT_SECRET.length + " chars)" : "(empty)");
console.log("GMAIL_REFRESH_TOKEN:", GMAIL_REFRESH_TOKEN ? "set (" + GMAIL_REFRESH_TOKEN.length + " chars)" : "(empty)");
console.log("--------------------------------------");

let transporter, mode;

if (SMTP_HOST && SMTP_USER && SMTP_PASS) {
  mode = "smtp";
  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_SECURE,
    auth: { user: SMTP_USER, pass: SMTP_PASS },
  });
} else if (GMAIL_USER && GMAIL_CLIENT_ID && GMAIL_CLIENT_SECRET && GMAIL_REFRESH_TOKEN) {
  mode = "gmail-oauth2";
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
} else {
  console.error("No SMTP or Gmail OAuth2 config found in .env");
  process.exit(1);
}

console.log(`Mode detected: ${mode}. Attempting to send test email to ${to} ...`);

transporter.verify()
  .then(() => {
    console.log("transporter.verify() succeeded.");
    return transporter.sendMail({
      from: `"ReviewDesk Test" <${SMTP_USER || GMAIL_USER}>`,
      to,
      subject: "ReviewDesk test email",
      text: "If you received this, email sending is working correctly.",
    });
  })
  .then((info) => {
    console.log("SENT SUCCESSFULLY. messageId:", info.messageId);
  })
  .catch((err) => {
    console.error("FAILED. Full error below:");
    console.error(err);
  });
