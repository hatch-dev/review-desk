// Auto-publishes promotions to LinkedIn once their scheduledDate arrives —
// no manual click needed for these. Runs on a plain hourly interval (same
// pattern as lib/linkedinTokenRefresh.js), no separate queue/redis needed.
//
// NOTE on scope: this job only picks up promotions with linkedInPageUrn
// explicitly set, since that's currently the only signal that a promotion
// is meant to go to LinkedIn at all (most promotions aren't). The manual
// "Post on LinkedIn" button additionally supports posting to a client's
// personal profile when no Page is connected (see lib/linkedinPublish.js),
// but that fallback isn't picked up here automatically — there's no
// "publish this to LinkedIn" flag independent of a Page URN yet. If
// scheduled personal-profile posting is needed later, add an explicit
// opt-in field on Promotion rather than inferring it.
const prisma = require("../db/prisma");
const { publishPromotionToLinkedIn } = require("./linkedinPublish");

async function runScheduledLinkedInPosts() {
  // scheduledDate is a @db.Date column (no time component) — "due" means
  // its date is today or earlier, so end-of-today is the right cutoff.
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);

  const due = await prisma.promotion.findMany({
    where: {
      scheduledDate: { lte: endOfToday },
      linkedInPageUrn: { not: null },
      linkedInPostStatus: { not: "Posted" },
    },
  });

  for (const promotion of due) {
    try {
      await publishPromotionToLinkedIn(promotion.id);
      console.log(`[linkedin-scheduled] Posted promotion ${promotion.id} to LinkedIn`);
    } catch (err) {
      console.error(`[linkedin-scheduled] Failed to post promotion ${promotion.id}:`, err.message);
    }
  }
}

// Call once at server startup — runs immediately, then every hour.
function startScheduledLinkedInPostsJob() {
  runScheduledLinkedInPosts().catch((err) =>
    console.error("[linkedin-scheduled] Initial run failed:", err.message)
  );
  setInterval(() => {
    runScheduledLinkedInPosts().catch((err) =>
      console.error("[linkedin-scheduled] Run failed:", err.message)
    );
  }, 60 * 60 * 1000);
}

module.exports = { startScheduledLinkedInPostsJob, runScheduledLinkedInPosts };
