// Publishes a Promotion to a Facebook Page. Used by routes/facebook.js.
const prisma = require("../db/prisma");
const { decrypt } = require("./facebookCrypto");
const { FACEBOOK_VERSION } = require("./facebookVersion");

const GRAPH_BASE = `https://graph.facebook.com/${FACEBOOK_VERSION}`;

// Carries a safe error code + clean message; raw Meta error text never leaves this file.
class FacebookPublishError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "FacebookPublishError";
    this.code = code;
  }
}

// Maps a raw Meta error to a safe code/message; unrecognized errors get a generic message.
// Mirrors classifyInstagramError in lib/instagramPublish.js — same Graph API error shape.
function classifyFacebookError(errData, httpStatus) {
  const err = errData?.error || {};
  const raw = `${err.message || ""} ${err.type || ""} ${err.code || ""} ${err.error_subcode || ""}`.toLowerCase();

  if (raw.includes("already been posted") || raw.includes("duplicate")) {
    return {
      code: "DUPLICATE_POST",
      message: "This promotion has already been posted to this Facebook Page.",
    };
  }
  if (
    httpStatus === 401 ||
    err.code === 190 ||
    raw.includes("expired") ||
    raw.includes("invalid oauth") ||
    raw.includes("session has been invalidated")
  ) {
    return {
      code: "AUTHORIZATION_ERROR",
      message: "Your Facebook connection needs to be reconnected.",
    };
  }
  if (
    httpStatus === 403 ||
    err.code === 200 ||
    err.code === 10 ||
    raw.includes("permission") ||
    raw.includes("does not have sufficient")
  ) {
    return {
      code: "INSUFFICIENT_PERMISSIONS",
      message: "This Facebook connection doesn't have permission to publish to this Page.",
    };
  }
  if (raw.includes("rate limit") || raw.includes("too many requests") || err.code === 4 || err.code === 32 || err.code === 17) {
    return {
      code: "RATE_LIMITED",
      message: "Facebook's publishing limit was reached for this Page — try again later.",
    };
  }
  if (raw.includes("format") || raw.includes("could not download") || raw.includes("media") || raw.includes("image") || raw.includes("video") || raw.includes("url")) {
    return {
      code: "INVALID_MEDIA",
      message: "Facebook could not process this creative — check the file format and try again.",
    };
  }
  return {
    code: "GENERIC_FACEBOOK_ERROR",
    message: "Facebook could not publish this promotion. Please try again.",
  };
}

// Logs the raw error server-side, then throws a classified FacebookPublishError.
async function throwClassifiedError(res, logLabel) {
  let errData = {};
  try { errData = await res.json(); } catch { /* body may be empty */ }
  console.error(`[facebook-publish] ${logLabel} rejected (${res.status}):`, JSON.stringify(errData));
  const { code, message } = classifyFacebookError(errData, res.status);
  throw new FacebookPublishError(code, message);
}

// Uses the version's Facebook caption, falling back to the legacy single
// caption, then to title + description. Mirrors buildCommentary/buildCaption
// in linkedinPublish.js / instagramPublish.js.
function buildMessage(promotion, version) {
  const platformCaption = version && (version.captionFacebook || version.caption);
  if (platformCaption) return platformCaption;
  return [promotion.title, promotion.description].filter(Boolean).join("\n\n");
}

// promotion.currentVersion (a Prisma relation on currentVersionId) is null
// whenever that pointer doesn't resolve to a real row. Mirrors
// resolveCurrentVersion in linkedinPublish.js / instagramPublish.js: falls
// back to the promotion's most recent creative and self-heals
// currentVersionId so the gap doesn't resurface on the next publish.
async function resolveCurrentVersion(promotion) {
  if (promotion.currentVersion) return promotion.currentVersion;

  console.warn(`[facebook-publish] promotion ${promotion.id}: currentVersionId did not resolve to a version — falling back to the latest uploaded creative`);

  const latest = await prisma.version.findFirst({
    where: { promotionId: promotion.id },
    orderBy: { version: "desc" },
    select: { id: true, url: true, fileType: true, fileName: true, caption: true, captionFacebook: true },
  });
  if (!latest) return null;

  try {
    await prisma.promotion.update({ where: { id: promotion.id }, data: { currentVersionId: latest.id } });
  } catch (err) {
    console.warn(`[facebook-publish] promotion ${promotion.id}: failed to self-heal currentVersionId:`, err.message);
  }

  return latest;
}

async function markFailed(promotionId) {
  await prisma.promotion.update({
    where: { id: promotionId },
    data: { facebookPostStatus: "Failed" },
  });
}

// Resolves the client ids this promotion's project may post as, matching
// the same primary-client + shared-project-clients rule linkedinPublish.js
// and instagramPublish.js use.
function eligibleClientIds(promotion) {
  return [
    promotion.project?.clientId,
    ...((promotion.project?.projectClients || []).map((pc) => pc.clientId)),
  ].filter((id) => id != null);
}

// Picks which connected Facebook Page to post to, and verifies it's actually
// reachable from this promotion's client BEFORE its token is ever decrypted
// or used — this (not the frontend-/promotion-supplied pageId) is the real
// trust boundary, satisfying "ensure one user cannot publish to another
// user's connected Facebook Page" / "validate Page ownership before
// publishing". Mirrors resolveAccount in lib/instagramPublish.js more
// closely than resolveAuthor in lib/linkedinPublish.js, since Facebook
// Pages — like Instagram accounts, but unlike LinkedIn's org URNs — need an
// explicit ownership check here rather than trusting the stored id alone.
async function resolvePage(promotion) {
  const clientIds = eligibleClientIds(promotion);
  if (!clientIds.length) {
    throw new Error("This promotion's project has no client to post to Facebook as");
  }

  const candidatePages = await prisma.facebookPage.findMany({
    where: { isActive: true, facebookAccount: { clientId: { in: clientIds } } },
    include: { facebookAccount: true },
  });

  if (promotion.facebookPageId) {
    const page = candidatePages.find((p) => p.pageId === promotion.facebookPageId);
    if (!page) {
      // Same safe message whether the id doesn't exist at all or belongs to
      // a different client — never reveal which.
      throw new FacebookPublishError(
        "FORBIDDEN_PAGE",
        "This Facebook Page isn't connected to this promotion's client."
      );
    }
    return page;
  }

  if (candidatePages.length === 1) return candidatePages[0];

  if (!candidatePages.length) {
    throw new Error("No Facebook Page connected for this client yet — connect one from the client's Facebook tab first");
  }

  // More than one Page and none picked yet — the route/frontend is expected
  // to have the user choose first (mirrors the LinkedIn page picker).
  throw new FacebookPublishError(
    "PAGE_SELECTION_REQUIRED",
    "This client has more than one connected Facebook Page — pick which one to post to."
  );
}

// Publishes a photo (image + message) to the Page's feed. Facebook fetches
// the image itself from `url`, same pattern as Instagram's image_url path.
async function publishPhoto({ pageId, pageAccessToken, imageUrl, message }) {
  const res = await fetch(`${GRAPH_BASE}/${pageId}/photos`, {
    method: "POST",
    headers: { Authorization: `Bearer ${pageAccessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ url: imageUrl, caption: message, published: true }),
  });
  if (!res.ok) await throwClassifiedError(res, "photo publish");

  const data = await res.json();
  // /photos returns { id: <photo id>, post_id: <page_post id> } — the
  // post_id (feed post) is what's user-visible/permalink-able; fall back to
  // the photo id if Meta ever omits post_id for some account configurations.
  const postId = data.post_id || data.id;
  if (!postId) throw new FacebookPublishError("GENERIC_FACEBOOK_ERROR", "Facebook did not confirm this post.");
  return postId;
}

// Publishes a video (file_url + description) to the Page. Facebook Pages
// accept MP4 the same way LinkedIn/Instagram do; larger files may take a
// while to process but the call itself returns immediately with the id.
async function publishVideo({ pageId, pageAccessToken, videoUrl, message }) {
  if (!videoUrl.toLowerCase().split("?")[0].endsWith(".mp4")) {
    throw new Error(
      "Facebook only accepts MP4 video for this publish path. This version's video file isn't an " +
      ".mp4 — re-upload the video as .mp4."
    );
  }

  const res = await fetch(`${GRAPH_BASE}/${pageId}/videos`, {
    method: "POST",
    headers: { Authorization: `Bearer ${pageAccessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ file_url: videoUrl, description: message, published: true }),
  });
  if (!res.ok) await throwClassifiedError(res, "video publish");

  const data = await res.json();
  if (!data.id) throw new FacebookPublishError("GENERIC_FACEBOOK_ERROR", "Facebook did not confirm this post.");
  return data.id;
}

// Publishes a plain text (no-media) post to the Page's feed.
async function publishTextOnly({ pageId, pageAccessToken, message }) {
  const res = await fetch(`${GRAPH_BASE}/${pageId}/feed`, {
    method: "POST",
    headers: { Authorization: `Bearer ${pageAccessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ message, published: true }),
  });
  if (!res.ok) await throwClassifiedError(res, "text post");

  const data = await res.json();
  if (!data.id) throw new FacebookPublishError("GENERIC_FACEBOOK_ERROR", "Facebook did not confirm this post.");
  return data.id;
}

async function publishPromotionToFacebook(promotionId) {
  const promotion = await prisma.promotion.findUnique({
    where: { id: promotionId },
    include: {
      project: {
        select: {
          clientId: true,
          projectClients: { select: { clientId: true } },
        },
      },
      currentVersion: {
        select: { url: true, fileType: true, fileName: true, caption: true, captionFacebook: true },
      },
    },
  });
  if (!promotion) throw new Error("Promotion not found");

  const version = await resolveCurrentVersion(promotion);

  const message = buildMessage(promotion, version);
  if (!message) {
    await markFailed(promotionId);
    throw new Error("Promotion has no caption, title, or description to post");
  }

  if (version && version.url && !["image", "video"].includes(version.fileType)) {
    await markFailed(promotionId);
    throw new FacebookPublishError(
      "UNSUPPORTED_MEDIA",
      "Facebook Page posts only support image or video creatives here — PDF and HTML creatives are posted as text-only. Remove the creative or attach an image/video to include media."
    );
  }

  let page;
  try {
    page = await resolvePage(promotion);
  } catch (err) {
    await markFailed(promotionId);
    throw err;
  }

  const pageAccessToken = decrypt(page.pageAccessTokenEnc);

  let postId;
  try {
    if (version && version.url && version.fileType === "image") {
      postId = await publishPhoto({ pageId: page.pageId, pageAccessToken, imageUrl: version.url, message });
    } else if (version && version.url && version.fileType === "video") {
      postId = await publishVideo({ pageId: page.pageId, pageAccessToken, videoUrl: version.url, message });
    } else {
      postId = await publishTextOnly({ pageId: page.pageId, pageAccessToken, message });
    }
  } catch (err) {
    await markFailed(promotionId);
    if (err instanceof FacebookPublishError) throw err;
    const wrapped = new Error(`Could not publish the promotion to Facebook: ${err.message}`);
    wrapped.code = "GENERIC_FACEBOOK_ERROR";
    throw wrapped;
  }

  // Only ever reaches here once Meta has actually confirmed the post — never
  // marked Posted before this, matching the LinkedIn/Instagram publish rule.
  await prisma.promotion.update({
    where: { id: promotionId },
    data: {
      facebookPageId: page.pageId,
      facebookPostId: postId,
      facebookPostStatus: "Posted",
      facebookPostedAt: new Date(),
    },
  });

  return { postId, pageId: page.pageId, permalink: `https://www.facebook.com/${postId}` };
}

module.exports = { publishPromotionToFacebook, FacebookPublishError };
