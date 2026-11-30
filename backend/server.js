require("dotenv").config();
const express = require("express");
const cors = require("cors");
const path = require("path");
const http = require("http");
const { initSocket } = require("./socket");

const app = express();

const configuredOrigins = Array.from(new Set([
  "http://localhost:5173",
  "http://localhost:5174",
  ...(process.env.CLIENT_URLS || "").split(","),
  process.env.CLIENT_URL || "",
].map((origin) => origin.trim().replace(/\/$/, "")).filter(Boolean)));

app.use(cors({
  origin(origin, callback) {
    if (!origin || configuredOrigins.includes(origin)) return callback(null, true);
    return callback(new Error(`CORS blocked for origin: ${origin}`));
  },
  credentials: true,
}));

app.use(express.json({ limit: "25mb" }));
app.use(express.urlencoded({ extended: true }));

const UPLOAD_DIR = path.join(__dirname, "uploads");
app.use("/uploads", express.static(UPLOAD_DIR));

// ── Routes
app.use("/api/auth",       require("./routes/auth"));
app.use("/api/projects",   require("./routes/projects"));
app.use("/api/campaigns",  require("./routes/campaigns"));
app.use("/api/prototypes", require("./routes/prototypes"));
app.use("/api/promotions", require("./routes/promotions"));
app.use("/api/seo",     require("./routes/seo"));
app.use("/api/search-console", require("./routes/searchConsoleOAuth")); // unauthenticated: Google OAuth callback only
app.use("/api/versions",   require("./routes/versions"));
app.use("/api/super-admin", require("./routes/superAdmin"));
app.use("/api/admin", require("./routes/admin"));
app.use("/api/client", require("./routes/client"));
app.use("/api/notifications", require("./routes/notifications"));
app.use("/api/linkedin", require("./routes/linkedin"));
app.use("/api/instagram", require("./routes/instagram"));
app.use("/api/facebook", require("./routes/facebook"));
app.use("/api/twitter", require("./routes/twitter"));
app.use("/api/public",        require("./routes/public")); // unauthenticated: campaign share links

const commentsRouter = require("./routes/comments");
const { clientsRouter, typesRouter } = require("./routes/misc");
app.use("/api/comments", commentsRouter);
app.use("/api/clients",  clientsRouter);
app.use("/api/types",    typesRouter);

// ── Health check
app.get("/health", (_req, res) => res.json({ status: "ok" }));

// ── 404
app.use((_req, res) => res.status(404).json({ error: "Route not found" }));

// ── Error handler
app.use((err, _req, res, _next) => {
  console.error(err.message);
  res.status(500).json({ error: err.message || "Internal server error" });
});


const server = http.createServer(app);
initSocket(server);

const PORT = process.env.PORT || 4000;
server.listen(PORT, () => console.log(`Review API → http://localhost:${PORT}`));

// ── Background jobs — TEMPORARILY DISABLED for local development
// TODO: Re-enable these once BOTH are true for the target database:
//   1. Schema migrations are applied (`npx prisma migrate deploy`) so the
//      linkedin_accounts / instagram_accounts / facebook_accounts /
//      twitter_accounts tables and the promotions.main_content column exist.
//   2. Social media app credentials/tokens are configured in .env
//      (LINKEDIN_*, META_*/INSTAGRAM_*, FACEBOOK_*, TWITTER_*).
// To re-enable: uncomment the blocks below. The lib/ modules and their
// exports are unchanged; only the startup calls are disabled here.
// NOTE: production must run these — do not deploy with them commented out.

// TODO(re-enable): LinkedIn token refresh job
// const { startLinkedInTokenRefreshJob } = require("./lib/linkedinTokenRefresh");
// startLinkedInTokenRefreshJob();

// TODO(re-enable): Instagram token refresh job
// const { startInstagramTokenRefreshJob } = require("./lib/instagramTokenRefresh");
// startInstagramTokenRefreshJob();

// TODO(re-enable): Facebook token refresh job
// const { startFacebookTokenRefreshJob } = require("./lib/facebookTokenRefresh");
// startFacebookTokenRefreshJob();

// TODO(re-enable): Twitter/X token refresh job
// const { startTwitterTokenRefreshJob } = require("./lib/twitterTokenRefresh");
// startTwitterTokenRefreshJob();

// TODO(re-enable): Task 4 — hourly job that auto-publishes promotions to
// LinkedIn once their scheduledDate arrives (linkedInPageUrn set, not yet Posted).
// const { startScheduledLinkedInPostsJob } = require("./lib/linkedinScheduledPostsJob");
// startScheduledLinkedInPostsJob();