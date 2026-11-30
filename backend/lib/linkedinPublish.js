// Publishes a Promotion to LinkedIn. Used by routes/linkedin.js and linkedinScheduledPostsJob.js.
const prisma = require("../db/prisma");
const { decrypt } = require("./linkedinCrypto");
const { LINKEDIN_VERSION } = require("./linkedinVersion");

function restliHeaders(accessToken) {
  return {
    Authorization: `Bearer ${accessToken}`,
    "LinkedIn-Version": LINKEDIN_VERSION,
    "X-Restli-Protocol-Version": "2.0.0",
  };
}

// Carries a safe error code + clean message; raw LinkedIn text never leaves this file.
class LinkedInPublishError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "LinkedInPublishError";
    this.code = code;
  }
}

// Maps a raw LinkedIn error to a safe code/message; unrecognized errors get a generic message.
function classifyLinkedInError(errData, httpStatus) {
  const raw = `${errData?.message || ""} ${errData?.serviceErrorCode || ""} ${errData?.code || ""}`.toLowerCase();

  if (raw.includes("duplicate")) {
    return {
      code: "DUPLICATE_POST",
      message: "This promotion has already been posted to LinkedIn.",
    };
  }
  if (
    httpStatus === 401 ||
    httpStatus === 403 ||
    raw.includes("expired") ||
    raw.includes("revoked") ||
    raw.includes("unauthorized") ||
    raw.includes("forbidden") ||
    raw.includes("invalid access token")
  ) {
    return {
      code: "AUTHORIZATION_ERROR",
      message: "Your LinkedIn connection needs to be reconnected.",
    };
  }
  if (raw.includes("not ready") || raw.includes("still processing") || raw.includes("waiting_upload")) {
    return {
      code: "MEDIA_NOT_READY",
      message: "The image is still being processed by LinkedIn. Please try again.",
    };
  }
  if (raw.includes("invalid") && (raw.includes("media") || raw.includes("image") || raw.includes("asset") || raw.includes("recipe"))) {
    return {
      code: "INVALID_MEDIA",
      message: "LinkedIn could not process this image.",
    };
  }
  return {
    code: "GENERIC_LINKEDIN_ERROR",
    message: "LinkedIn could not publish this promotion. Please try again.",
  };
}

// Logs the raw error server-side, then throws a classified LinkedInPublishError.
async function throwClassifiedError(res, logLabel) {
  let errData = {};
  try { errData = await res.json(); } catch { /* body may be empty */ }
  console.error(`[linkedin-publish] ${logLabel} rejected (${res.status}):`, JSON.stringify(errData));
  const { code, message } = classifyLinkedInError(errData, res.status);
  throw new LinkedInPublishError(code, message);
}

// Uses the version's LinkedIn caption, falling back to title + description.
// Takes the resolved version explicitly (see resolveCurrentVersion) instead
// of reading promotion.currentVersion directly — that relation is null
// whenever currentVersionId is stale/unset, which used to make this silently
// fall back to title+description even when a real caption existed on the
// promotion's actual latest creative.
function buildCommentary(promotion, version) {
  const platformCaption = version && (version.captionLinkedin || version.caption);
  if (platformCaption) return platformCaption;
  return [promotion.title, promotion.description].filter(Boolean).join("\n\n");
}

// promotion.currentVersion (a Prisma relation on currentVersionId) is null
// whenever that pointer doesn't resolve to a real row — e.g. the version it
// pointed to was deleted, or it was never set. The frontend already covers
// this gap (PromotionDetailPage.jsx falls back to the promotion's other
// versions when currentVersionId doesn't match), but this publish path had
// no equivalent fallback: it just proceeded with `version` as null, which
// silently dropped BOTH the real caption (falling back to title+description)
// AND the media attachment (image/video/pdf never got attached), producing
// a text-only post with the wrong text and no visible failure anywhere.
//
// This resolves the same way the frontend does — falling back to the
// promotion's most recent creative — and self-heals currentVersionId so the
// gap doesn't resurface on the next publish.
async function resolveCurrentVersion(promotion) {
  if (promotion.currentVersion) return promotion.currentVersion;

  console.warn(`[linkedin-publish] promotion ${promotion.id}: currentVersionId did not resolve to a version — falling back to the latest uploaded creative`);

  const latest = await prisma.version.findFirst({
    where: { promotionId: promotion.id },
    orderBy: { version: "desc" },
    select: { id: true, url: true, fileType: true, fileName: true, caption: true, captionLinkedin: true },
  });
  if (!latest) return null;

  // Self-heal so future publishes (and the review UI) don't hit this same gap.
  try {
    await prisma.promotion.update({ where: { id: promotion.id }, data: { currentVersionId: latest.id } });
  } catch (err) {
    console.warn(`[linkedin-publish] promotion ${promotion.id}: failed to self-heal currentVersionId:`, err.message);
  }

  return latest;
}

async function markFailed(promotionId) {
  await prisma.promotion.update({
    where: { id: promotionId },
    data: { linkedInPostStatus: "Failed" },
  });
}

// Picks Company Page or personal profile + access token to post with.
async function resolveAuthor(promotion) {
  if (promotion.linkedInPageUrn) {
    const page = await prisma.linkedInPage.findFirst({
      where: { organizationUrn: promotion.linkedInPageUrn, isActive: true },
      include: { linkedInAccount: true },
    });
    if (!page) {
      throw new Error("Selected LinkedIn page is no longer connected — reconnect it and pick the page again");
    }
    return {
      authorUrn: promotion.linkedInPageUrn,
      accessToken: decrypt(page.linkedInAccount.accessTokenEnc),
    };
  }

  const clientIds = [
    promotion.project?.clientId,
    ...((promotion.project?.projectClients || []).map((pc) => pc.clientId)),
  ].filter((id) => id != null);

  if (!clientIds.length) {
    throw new Error("This promotion's project has no client to post to LinkedIn as");
  }

  const account = await prisma.linkedInAccount.findFirst({
    where: { clientId: { in: clientIds } },
    orderBy: { createdAt: "desc" },
  });

  if (!account) {
    throw new Error("No LinkedIn account connected for this client yet — connect one from the client's LinkedIn tab first");
  }

  return {
    authorUrn: `urn:li:person:${account.memberUrn}`,
    accessToken: decrypt(account.accessTokenEnc),
  };
}

// Uploads one image to LinkedIn and returns the image URN for the post.
async function uploadImageToLinkedIn({ accessToken, authorUrn, imageUrl }) {
  const initRes = await fetch("https://api.linkedin.com/rest/images?action=initializeUpload", {
    method: "POST",
    headers: { ...restliHeaders(accessToken), "Content-Type": "application/json" },
    body: JSON.stringify({ initializeUploadRequest: { owner: authorUrn } }),
  });

  if (!initRes.ok) {
    await throwClassifiedError(initRes, "image initializeUpload");
  }

  const initData = await initRes.json();
  const uploadUrl = initData.value?.uploadUrl;
  const imageUrn = initData.value?.image;
  if (!uploadUrl || !imageUrn) {
    throw new LinkedInPublishError("INVALID_MEDIA", "LinkedIn could not process this image.");
  }

  // Fetch the promotion's S3-hosted image bytes to relay to LinkedIn.
  const imageRes = await fetch(imageUrl);
  if (!imageRes.ok) {
    throw new Error("Could not fetch the promotion image to upload to LinkedIn");
  }
  const contentType = imageRes.headers.get("content-type") || "image/jpeg";
  const imageBuffer = Buffer.from(await imageRes.arrayBuffer());

  const putRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": contentType,
    },
    body: imageBuffer,
  });
  if (!putRes.ok) {
    throw new LinkedInPublishError("INVALID_MEDIA", "LinkedIn could not process this image.");
  }

  // Image uploads are async too — wait for AVAILABLE before the post references it.
  await pollUntilAvailable({
    url: `https://api.linkedin.com/rest/images/${encodeURIComponent(imageUrn)}`,
    accessToken,
    label: "image",
  });

  return imageUrn;
}

// Polls a LinkedIn asset until it's AVAILABLE, before it's used in a post.
async function pollUntilAvailable({ url, accessToken, label, maxAttempts = 20, intervalMs = 3000 }) {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const res = await fetch(url, { headers: restliHeaders(accessToken) });
    if (!res.ok) {
      await throwClassifiedError(res, `${label} status check`);
    }
    const data = await res.json();
    if (data.status === "AVAILABLE") return data;
    if (data.status === "PROCESSING_FAILED" || data.status === "FAILED") {
      console.error(`[linkedin-publish] ${label} processing failed on LinkedIn:`, JSON.stringify(data));
      throw new LinkedInPublishError(
        "INVALID_MEDIA",
        label === "image" ? "LinkedIn could not process this image." : `LinkedIn could not process the ${label}.`
      );
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`Timed out waiting for LinkedIn to finish processing the ${label} — try posting again in a minute`);
}

// Uploads MP4 videos to LinkedIn via a 3-step chunked upload flow.
async function uploadVideoToLinkedIn({ accessToken, authorUrn, videoUrl }) {
  if (!videoUrl.toLowerCase().split("?")[0].endsWith(".mp4")) {
    throw new Error(
      "LinkedIn only accepts MP4 video. This version's video file isn't an .mp4 " +
      "(compression falls back to the original format when ffmpeg isn't available " +
      "or doesn't shrink it) — re-upload the video as .mp4."
    );
  }

  const videoRes = await fetch(videoUrl);
  if (!videoRes.ok) throw new Error("Could not fetch the promotion video to upload to LinkedIn");
  const videoBuffer = Buffer.from(await videoRes.arrayBuffer());

  const initRes = await fetch("https://api.linkedin.com/rest/videos?action=initializeUpload", {
    method: "POST",
    headers: { ...restliHeaders(accessToken), "Content-Type": "application/json" },
    body: JSON.stringify({
      initializeUploadRequest: {
        owner: authorUrn,
        fileSizeBytes: videoBuffer.length,
        uploadCaptions: false,
        uploadThumbnail: false,
      },
    }),
  });
  if (!initRes.ok) {
    await throwClassifiedError(initRes, "video initializeUpload");
  }

  const initData = await initRes.json();
  const videoUrn = initData.value?.video;
  const uploadInstructions = initData.value?.uploadInstructions || [];
  if (!videoUrn || !uploadInstructions.length) {
    throw new Error("LinkedIn did not return video upload instructions");
  }

  // Uploads chunks in order and collects ETags for finalization.
  const uploadedPartIds = [];
  for (const part of uploadInstructions) {
    const chunk = videoBuffer.subarray(part.firstByte, part.lastByte + 1);
    const putRes = await fetch(part.uploadUrl, { method: "PUT", body: chunk });
    if (!putRes.ok) {
      throw new Error(`LinkedIn rejected a video chunk upload (${putRes.status})`);
    }
    const etag = putRes.headers.get("etag");
    if (!etag) throw new Error("LinkedIn did not return an ETag for a video chunk");
    uploadedPartIds.push(etag);
  }

  const finalizeRes = await fetch("https://api.linkedin.com/rest/videos?action=finalizeUpload", {
    method: "POST",
    headers: { ...restliHeaders(accessToken), "Content-Type": "application/json" },
    body: JSON.stringify({
      finalizeUploadRequest: { video: videoUrn, uploadToken: "", uploadedPartIds },
    }),
  });
  if (!finalizeRes.ok) {
    await throwClassifiedError(finalizeRes, "video finalizeUpload");
  }

  // Video processing is async — wait for AVAILABLE before referencing it.
  await pollUntilAvailable({
    url: `https://api.linkedin.com/rest/videos/${encodeURIComponent(videoUrn)}`,
    accessToken,
    label: "video",
  });

  return videoUrn;
}

// Uploads PDFs via the LinkedIn Documents API.
async function uploadDocumentToLinkedIn({ accessToken, authorUrn, documentUrl }) {
  const initRes = await fetch("https://api.linkedin.com/rest/documents?action=initializeUpload", {
    method: "POST",
    headers: { ...restliHeaders(accessToken), "Content-Type": "application/json" },
    body: JSON.stringify({ initializeUploadRequest: { owner: authorUrn } }),
  });
  if (!initRes.ok) {
    await throwClassifiedError(initRes, "document initializeUpload");
  }

  const initData = await initRes.json();
  const uploadUrl = initData.value?.uploadUrl;
  const documentUrn = initData.value?.document;
  if (!uploadUrl || !documentUrn) {
    throw new Error("LinkedIn did not return a document upload URL");
  }

  const docRes = await fetch(documentUrl);
  if (!docRes.ok) throw new Error("Could not fetch the promotion PDF to upload to LinkedIn");
  const docBuffer = Buffer.from(await docRes.arrayBuffer());

  const putRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/pdf" },
    body: docBuffer,
  });
  if (!putRes.ok) {
    throw new LinkedInPublishError("INVALID_MEDIA", "LinkedIn could not process this document.");
  }

  // Documents are processed asynchronously too.
  await pollUntilAvailable({
    url: `https://api.linkedin.com/rest/documents/${encodeURIComponent(documentUrn)}`,
    accessToken,
    label: "PDF",
  });

  return documentUrn;
}

async function publishPromotionToLinkedIn(promotionId) {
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
        select: { url: true, fileType: true, fileName: true, caption: true, captionLinkedin: true },
      },
    },
  });
  if (!promotion) throw new Error("Promotion not found");

  const version = await resolveCurrentVersion(promotion);

  const commentary = buildCommentary(promotion, version);
  if (!commentary) {
    await markFailed(promotionId);
    throw new Error("Promotion has no caption, title, or description to post");
  }

  // TEMP diagnostic log — remove once posting is confirmed working.
  const usedPlatformCaption = !!(version && (version.captionLinkedin || version.caption));
  console.log(`[linkedin-publish] promotion ${promotionId}: commentary source=${usedPlatformCaption ? "version caption" : "title+description fallback"}, resolvedVersion=${version ? `(fileType=${version.fileType},hasUrl=${!!version.url})` : "none"}`);

  let authorUrn, accessToken;
  try {
    ({ authorUrn, accessToken } = await resolveAuthor(promotion));
  } catch (err) {
    await markFailed(promotionId);
    throw err;
  }

  // TEMP diagnostic log — remove once posting is confirmed working.
  console.log(`[linkedin-publish] promotion ${promotionId}: posting as ${authorUrn}`);

  // Attaches the current version's media: image, video, or PDF.
  let mediaUrn = null;
  let mediaKind = null; // "image" | "video" | "document"
  if (version && version.url && ["image", "video", "pdf"].includes(version.fileType)) {
    try {
      if (version.fileType === "image") {
        mediaUrn = await uploadImageToLinkedIn({ accessToken, authorUrn, imageUrl: version.url });
        mediaKind = "image";
      } else if (version.fileType === "video") {
        mediaUrn = await uploadVideoToLinkedIn({ accessToken, authorUrn, videoUrl: version.url });
        mediaKind = "video";
      } else if (version.fileType === "pdf") {
        mediaUrn = await uploadDocumentToLinkedIn({ accessToken, authorUrn, documentUrl: version.url });
        mediaKind = "document";
      }
      // TEMP diagnostic log — remove once posting is confirmed working.
      console.log(`[linkedin-publish] promotion ${promotionId}: ${mediaKind} uploaded, urn=${mediaUrn}`);
    } catch (err) {
      // TEMP diagnostic log — remove once posting is confirmed working.
      console.error(`[linkedin-publish] promotion ${promotionId}: ${version.fileType} upload failed:`, err.message);
      await markFailed(promotionId);
      // Keep the classified error as-is; wrap other errors with context.
      if (err instanceof LinkedInPublishError) throw err;
      const wrapped = new Error(`Could not attach the promotion ${version.fileType} to the LinkedIn post: ${err.message}`);
      wrapped.code = "GENERIC_LINKEDIN_ERROR";
      throw wrapped;
    }
  }

  const postBody = {
    author: authorUrn,
    commentary,
    visibility: "PUBLIC",
    distribution: {
      feedDistribution: "MAIN_FEED",
      targetEntities: [],
      thirdPartyDistributionChannels: [],
    },
    lifecycleState: "PUBLISHED",
    isReshareDisabledByAuthor: false,
  };
  if (mediaUrn) {
    postBody.content = { media: { id: mediaUrn } };
    // Adds a required title to LinkedIn document media.
    if (mediaKind === "document") {
      postBody.content.media.title = promotion.title || version.fileName || "Document";
    }
  }

  let postRes;
  try {
    postRes = await fetch("https://api.linkedin.com/rest/posts", {
      method: "POST",
      headers: { ...restliHeaders(accessToken), "Content-Type": "application/json" },
      body: JSON.stringify(postBody),
    });
  } catch (err) {
    // TEMP diagnostic log — remove once posting is confirmed working.
    console.error(`[linkedin-publish] promotion ${promotionId}: network error:`, err.message);
    await markFailed(promotionId);
    throw new Error("Could not reach LinkedIn — please try again");
  }

  if (!postRes.ok) {
    let errData = {};
    try { errData = await postRes.json(); } catch { /* body may be empty */ }
    // Raw LinkedIn error is logged server-side only, never sent to the frontend.
    console.error(`[linkedin-publish] promotion ${promotionId}: rejected (${postRes.status}):`, JSON.stringify(errData));
    await markFailed(promotionId);
    const { code, message } = classifyLinkedInError(errData, postRes.status);
    throw new LinkedInPublishError(code, message);
  }

  const postUrn = postRes.headers.get("x-restli-id") || postRes.headers.get("x-linkedin-id") || null;
  // TEMP diagnostic log — remove once posting is confirmed working.
  console.log(`[linkedin-publish] promotion ${promotionId}: success, urn=${postUrn}`);

  await prisma.promotion.update({
    where: { id: promotionId },
    data: { linkedInPostUrn: postUrn, linkedInPostStatus: "Posted" },
  });

  return { postUrn };
}

module.exports = { publishPromotionToLinkedIn, LinkedInPublishError };