// Google Search Console OAuth callback.
//
// Mounted at /api/search-console in server.js, deliberately OUTSIDE /api/seo:
// the SEO router applies requireAuth to every path, but Google's redirect back
// to GOOGLE_REDIRECT_URI cannot carry the app's Bearer token. This route only
// verifies the signed state, exchanges the code server-side and hands the
// browser an opaque single-use grant id — the authenticated
// POST /api/seo/search-console/connect/finalize then attaches the connection.
//
// GOOGLE_REDIRECT_URI must be the public URL of this route. ReviewDesk:
//   https://cloud.hatch2web.com/review-desk/api/search-console/callback
// (registered as an Authorized redirect URI on the Google OAuth client).
// The reverse proxy strips the /review-desk prefix, so Express sees
// /api/search-console/callback. After the callback the browser is sent back
// to GOOGLE_FRONTEND_URL (https://cloud.hatch2web.com/review-desk).
const { Router } = require("express");
const prisma = require("../db/prisma");
const {
  createOAuthCallbackHandler,
  createWebsiteAuthorizeHandler,
  AUTHORIZE_WEBSITE_ROUTE,
} = require("../lib/seoSearchConsoleRoutes");
const { CALLBACK_ROUTE } = require("../lib/googleSearchConsole");

const router = Router();

router.get(CALLBACK_ROUTE, createOAuthCallbackHandler({ prisma }));
// Shareable "Authorize website" link for a client's website owner (signed,
// expiring, bound to one SEO project). Redirects to Google's consent screen.
router.get(AUTHORIZE_WEBSITE_ROUTE, createWebsiteAuthorizeHandler({ prisma }));

module.exports = router;
