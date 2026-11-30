// Publishes a Promotion to Instagram. Used by routes/instagram.js.
const prisma = require("../db/prisma");
const { decrypt } = require("./instagramCrypto");
const { INSTAGRAM_VERSION } = require("./instagramVersion");

const GRAPH_BASE = `https://graph.instagram.com/${INSTAGRAM_VERSION}`;

// Carries a safe error code + clean message; raw Meta error text never leaves this file.
class InstagramPublishError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "InstagramPublishError";
    this.code = code;
  }
}

// Maps a raw Meta error to a safe code/message; unrecognized errors get a generic message.
function classifyInstagramError(errData, httpStatus) {
  const err = errData?.error || {};
  const raw = `${err.message || ""} ${err.type || ""} ${err.code || ""} ${err.error_subcode || ""}`.toLowerCase();

  if (raw.includes("already been shared") || raw.includes("duplicate")) {
    return {
      code: "DUPLICATE_POST",
      message: "This creative has already been posted to this Instagram account.",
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
      message: "Your Instagram connection needs to be reconnected.",
    };
  }
  if (raw.includes("rate limit") || raw.includes("too many requests") || err.code === 4 || err.code === 32 || err.code === 17) {
    return {
      code: "RATE_LIMITED",
      message: "Instagram's publishing limit was reached for this account — try again later.",
    };
  }
  if (raw.includes("format") || raw.includes("could not download") || raw.includes("media") || raw.includes("image") || raw.includes("video") || raw.includes("url")) {
    return {
      code: "INVALID_MEDIA",
      message: "Instagram could not process this creative — check the file format and try again.",
    };
  }
  return {
    code: "GENERIC_INSTAGRAM_ERROR",
    message: "Instagram could not publish this promotion. Please try again.",
  };
}

// Logs the raw error server-side, then throws a classified InstagramPublishError.
async function throwClassifiedError(res, logLabel) {
  let errData = {};
  try { errData = await res.json(); } catch { /* body may be empty */ }
  console.error(`[instagram-publish] ${logLabel} rejected (${res.status}):`, JSON.stringify(errData));
  const { code, message } = classifyInstagramError(errData, res.status);
  throw new InstagramPublishError(code, message);
}

// Uses the version's Instagram caption, falling back to title + description.
// Takes the resolved version explicitly (see resolveCurrentVersion) instead
// of reading promotion.currentVersion directly — that relation is null
// whenever currentVersionId is stale/unset.
function buildCaption(promotion, version) {
  const platformCaption = version && (version.captionInstagram || version.caption);
  if (platformCaption) return platformCaption;
  return [promotion.title, promotion.description].filter(Boolean).join("\n\n");
}

// promotion.currentVersion (a Prisma relation on currentVersionId) is null
// whenever that pointer doesn't resolve to a real row — e.g. the version it
// pointed to was deleted, or it was never set. Mirrors resolveCurrentVersion
// in linkedinPublish.js: falls back to the promotion's most recent creative
// and self-heals currentVersionId so the gap doesn't resurface on the next
// publish (and so the review UI's Instagram button stops being blocked too).
async function resolveCurrentVersion(promotion) {
  if (promotion.currentVersion) return promotion.currentVersion;

  console.warn(`[instagram-publish] promotion ${promotion.id}: currentVersionId did not resolve to a version — falling back to the latest uploaded creative`);

  const latest = await prisma.version.findFirst({
    where: { promotionId: promotion.id },
    orderBy: { version: "desc" },
    select: { id: true, url: true, fileType: true, fileName: true, caption: true, captionInstagram: true },
  });
  if (!latest) return null;

  try {
    await prisma.promotion.update({ where: { id: promotion.id }, data: { currentVersionId: latest.id } });
  } catch (err) {
    console.warn(`[instagram-publish] promotion ${promotion.id}: failed to self-heal currentVersionId:`, err.message);
  }

  return latest;
}

async function markFailed(promotionId) {
  await prisma.promotion.update({
    where: { id: promotionId },
    data: { instagramPostStatus: "Failed" },
  });
}

// Resolves the client ids this promotion's project may post as, matching
// the same primary-client + shared-project-clients rule linkedinPublish.js uses.
function eligibleClientIds(promotion) {
  return [
    promotion.project?.clientId,
    ...((promotion.project?.projectClients || []).map((pc) => pc.clientId)),
  ].filter((id) => id != null);
}

// Confirms the given Instagram account is actually connected to this
// promotion's client before its token is ever used — the accountId always
// arrives from the frontend, so this check is what makes it safe to trust.
async function resolveAccount(promotion, accountId) {
  if (!accountId) {
    throw new Error("No Instagram account selected for this promotion");
  }
  const clientIds = eligibleClientIds(promotion);
  if (!clientIds.length) {
    throw new Error("This promotion's project has no client to post to Instagram as");
  }

  const account = await prisma.instagramAccount.findUnique({ where: { id: accountId } });
  if (!account || !clientIds.includes(account.clientId)) {
    // Same safe message either way — never reveal whether the id exists
    // for a different client, only that it isn't usable here.
    throw new InstagramPublishError(
      "FORBIDDEN_ACCOUNT",
      "This Instagram account isn't connected to this promotion's client."
    );
  }
  return account;
}

// Creates an image media container. Instagram only accepts JPEG for the
// image_url path, so this rejects other formats before calling Meta at all.
async function createImageContainer({ igUserId, accessToken, imageUrl, caption }) {
  const cleanUrl = imageUrl.toLowerCase().split("?")[0];
  if (!cleanUrl.endsWith(".jpg") && !cleanUrl.endsWith(".jpeg")) {
    throw new Error(
      "Instagram only accepts JPEG images for publishing. This version's image isn't a " +
      ".jpg/.jpeg — re-upload the creative as a JPEG to post it."
    );
  }

  const res = await fetch(`${GRAPH_BASE}/${igUserId}/media`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ image_url: imageUrl, caption }),
  });
  if (!res.ok) await throwClassifiedError(res, "image media container");

  const data = await res.json();
  if (!data.id) throw new InstagramPublishError("INVALID_MEDIA", "Instagram did not return a container for this image.");
  return data.id;
}

// Creates a video (Reels) media container. Only MP4 is accepted, matching
// the same defensive check linkedinPublish.js does for LinkedIn video.
async function createVideoContainer({ igUserId, accessToken, videoUrl, caption }) {
  if (!videoUrl.toLowerCase().split("?")[0].endsWith(".mp4")) {
    throw new Error(
      "Instagram only accepts MP4 video. This version's video file isn't an .mp4 " +
      "(compression falls back to the original format when ffmpeg isn't available " +
      "or doesn't shrink it) — re-upload the video as .mp4."
    );
  }

  const res = await fetch(`${GRAPH_BASE}/${igUserId}/media`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ media_type: "REELS", video_url: videoUrl, caption, share_to_feed: true }),
  });
  if (!res.ok) await throwClassifiedError(res, "video media container");

  const data = await res.json();
  if (!data.id) throw new InstagramPublishError("INVALID_MEDIA", "Instagram did not return a container for this video.");
  return data.id;
}

// Polls a media container until Meta finishes processing it, before publish
// is allowed to reference it — required for video, done for images too
// since large image containers can briefly report IN_PROGRESS as well.
async function pollContainerUntilFinished({ containerId, accessToken, maxAttempts = 20, intervalMs = 3000 }) {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const res = await fetch(`${GRAPH_BASE}/${containerId}?fields=status_code&access_token=${encodeURIComponent(accessToken)}`);
    if (!res.ok) await throwClassifiedError(res, "container status check");

    const data = await res.json();
    if (data.status_code === "FINISHED") return data;
    if (data.status_code === "ERROR" || data.status_code === "EXPIRED") {
      console.error(`[instagram-publish] container ${containerId} failed on Meta:`, JSON.stringify(data));
      throw new InstagramPublishError("INVALID_MEDIA", "Instagram could not process this creative.");
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error("Timed out waiting for Instagram to finish processing the media — try posting again in a minute");
}

// Publishes a finished container and returns the resulting Instagram media id.
async function publishContainer({ igUserId, accessToken, containerId }) {
  const res = await fetch(`${GRAPH_BASE}/${igUserId}/media_publish`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ creation_id: containerId }),
  });
  if (!res.ok) await throwClassifiedError(res, "media_publish");

  const data = await res.json();
  if (!data.id) throw new InstagramPublishError("GENERIC_INSTAGRAM_ERROR", "Instagram did not confirm this post.");
  return data.id;
}

async function publishPromotionToInstagram(promotionId, accountId) {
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
        select: { url: true, fileType: true, fileName: true, caption: true, captionInstagram: true },
      },
    },
  });
  if (!promotion) throw new Error("Promotion not found");

  const version = await resolveCurrentVersion(promotion);
  if (!version || !version.url) {
    throw new Error("This promotion has no creative attached to post to Instagram");
  }
  if (!["image", "video"].includes(version.fileType)) {
    throw new InstagramPublishError(
      "UNSUPPORTED_MEDIA",
      "Instagram only supports image or video posts — PDF and HTML creatives can't be published there."
    );
  }

  const caption = buildCaption(promotion, version);

  // Verifies ownership before the account's token is ever decrypted or used —
  // accountId is frontend-supplied, so this is the actual trust boundary.
  let account;
  try {
    account = await resolveAccount(promotion, accountId);
  } catch (err) {
    await markFailed(promotionId);
    throw err;
  }

  const accessToken = decrypt(account.accessTokenEnc);

  let containerId;
  try {
    if (version.fileType === "image") {
      containerId = await createImageContainer({ igUserId: account.igUserId, accessToken, imageUrl: version.url, caption });
    } else {
      containerId = await createVideoContainer({ igUserId: account.igUserId, accessToken, videoUrl: version.url, caption });
    }
    await pollContainerUntilFinished({ containerId, accessToken });
  } catch (err) {
    await markFailed(promotionId);
    if (err instanceof InstagramPublishError) throw err;
    const wrapped = new Error(`Could not prepare the promotion ${version.fileType} for Instagram: ${err.message}`);
    wrapped.code = "GENERIC_INSTAGRAM_ERROR";
    throw wrapped;
  }

  let mediaId;
  try {
    mediaId = await publishContainer({ igUserId: account.igUserId, accessToken, containerId });
  } catch (err) {
    await markFailed(promotionId);
    throw err;
  }

  // Only ever reaches here once Meta has actually confirmed the post — never
  // marked Posted before this, per the "confirm before marking published" rule.
  await prisma.promotion.update({
    where: { id: promotionId },
    data: {
      instagramAccountId: account.id,
      instagramPostId: mediaId,
      instagramPostStatus: "Posted",
      instagramPostedAt: new Date(),
    },
  });

  return { postId: mediaId, accountId: account.id };
}

module.exports = { publishPromotionToInstagram, InstagramPublishError };