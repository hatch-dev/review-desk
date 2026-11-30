const prisma = require("../db/prisma");
const { decrypt } = require("./twitterCrypto");

const API_BASE = "https://api.twitter.com/2";

const MEDIA_API_BASE = "https://api.x.com/2/media/upload";

const MAX_TWEET_LENGTH = 280;

class TwitterPublishError extends Error {
  constructor(code, message, debug) {
    super(message);
    this.name = "TwitterPublishError";
    this.code = code;
    this.debug = debug || null;
  }
}

function classifyTwitterError(errData, httpStatus) {

  const errArray = Array.isArray(errData?.errors) ? errData.errors : [];
  const arrayMessage = errArray.map((e) => e.message || e.detail || e.title || "").join(" ");
  const v1Code = errArray[0]?.code;
  const topLevelDetail = errData?.detail || errData?.title || errData?.error_description || errData?.error || "";
  const raw = `${arrayMessage} ${topLevelDetail}`.toLowerCase();

  if (raw.includes("duplicate") || v1Code === 187) {
    return {
      code: "DUPLICATE_POST",
      message: "This promotion has already been posted to X (Twitter).",
    };
  }
  if (
    httpStatus === 401 ||
    raw.includes("unauthorized") ||
    raw.includes("token") && raw.includes("expired") ||
    raw.includes("invalid or expired token")
  ) {
    return {
      code: "AUTHORIZATION_ERROR",
      message: "Your X (Twitter) connection needs to be reconnected.",
    };
  }
  if (httpStatus === 403) {
    return {
      code: "FORBIDDEN",
      message: "X rejected this post — the connected account may not have posting permission, or this content may violate X's rules.",
    };
  }
  if (httpStatus === 429 || raw.includes("rate limit") || raw.includes("too many requests")) {
    return {
      code: "RATE_LIMITED",
      message: "X's posting limit was reached for this account — try again later.",
    };
  }

  if (httpStatus === 402 || raw.includes("credits depleted") || errData?.type?.includes?.("credits-depleted")) {
    return {
      code: "BILLING_ERROR",
      message: "X (Twitter) rejected this post because the connected X Developer App is out of API credits. Add credits or upgrade the plan in the X Developer Portal, then try again — this isn't something reconnecting the account or retrying will fix.",
    };
  }
  if (raw.includes("media") || raw.includes("unsupported file") || raw.includes("image") || raw.includes("video")) {
    return {
      code: "INVALID_MEDIA",
      message: "X could not process this creative.",
    };
  }
  return {
    code: "GENERIC_TWITTER_ERROR",
    message: "X (Twitter) could not publish this promotion. Please try again.",
  };
}

function requestIdFrom(res) {
  return res.headers.get("x-request-id") || res.headers.get("x-transaction-id") || null;
}


async function throwClassifiedError(res, logLabel, endpoint) {
  let errData = {};
  try { errData = await res.json(); } catch { /* body may be empty */ }
  console.error(`[twitter-publish] ${logLabel} rejected (${res.status}):`, JSON.stringify(errData));
  const { code, message } = classifyTwitterError(errData, res.status);
  throw new TwitterPublishError(code, message, {
    endpoint: endpoint || logLabel,
    status: res.status,
    requestId: requestIdFrom(res),
    body: errData,
  });
}

// Uses the version's X/Twitter caption, falling back to title + description
// — same fallback rule as buildCommentary (LinkedIn) / buildCaption (Instagram).
function buildText(promotion, version) {
  const platformCaption = version && version.captionTwitter;
  if (platformCaption) return platformCaption;
  return [promotion.title, promotion.description].filter(Boolean).join("\n\n");
}

// promotion.currentVersion (a Prisma relation on currentVersionId) is null
// whenever that pointer doesn't resolve to a real row 
async function resolveCurrentVersion(promotion) {
  if (promotion.currentVersion) return promotion.currentVersion;

  console.warn(`[twitter-publish] promotion ${promotion.id}: currentVersionId did not resolve to a version — falling back to the latest uploaded creative`);

  const latest = await prisma.version.findFirst({
    where: { promotionId: promotion.id },
    orderBy: { version: "desc" },
    select: { id: true, url: true, fileType: true, fileName: true, caption: true, captionTwitter: true },
  });
  if (!latest) return null;

  try {
    await prisma.promotion.update({ where: { id: promotion.id }, data: { currentVersionId: latest.id } });
  } catch (err) {
    console.warn(`[twitter-publish] promotion ${promotion.id}: failed to self-heal currentVersionId:`, err.message);
  }

  return latest;
}

async function markFailed(promotionId) {
  await prisma.promotion.update({
    where: { id: promotionId },
    data: { twitterPostStatus: "Failed" },
  });
}

// Resolves the client ids this promotion's project may post as, matching
// the same primary-client + shared-project-clients rule the other three
// platforms' publish files use.
function eligibleClientIds(promotion) {
  return [
    promotion.project?.clientId,
    ...((promotion.project?.projectClients || []).map((pc) => pc.clientId)),
  ].filter((id) => id != null);
}

// Confirms the given Twitter account is actually connected to this
// promotion's client before its token is ever used 
async function resolveAccount(promotion, accountId) {
  if (!accountId) {
    throw new Error("No X (Twitter) account selected for this promotion");
  }
  const clientIds = eligibleClientIds(promotion);
  if (!clientIds.length) {
    throw new Error("This promotion's project has no client to post to X (Twitter) as");
  }

  const account = await prisma.twitterAccount.findUnique({ where: { id: accountId } });
  if (!account || !clientIds.includes(account.clientId)) {
    // Same safe message either way — never reveal whether the id exists
    // for a different client, only that it isn't usable here.
    throw new TwitterPublishError(
      "FORBIDDEN_ACCOUNT",
      "This X (Twitter) account isn't connected to this promotion's client."
    );
  }
  if (account.connectionStatus === "needs_reconnect") {
    throw new TwitterPublishError(
      "AUTHORIZATION_ERROR",
      "This X (Twitter) connection needs to be reconnected before posting."
    );
  }
  if (account.connectionStatus === "insufficient_scope") {
    // Set at connect/refresh time (see routes/twitter.js callback and
    // lib/twitterTokenRefresh.js) when X's token response didn't include
    // "tweet.write" 
    throw new TwitterPublishError(
      "AUTHORIZATION_ERROR",
      "This X (Twitter) connection doesn't have posting permission. Reconnect it after confirming the X app's User authentication settings are set to Read and write."
    );
  }
 
  if (account.grantedScopes && !account.grantedScopes.split(/\s+/).includes("tweet.write")) {
    console.error(`[twitter-publish] twitterAccountId=${account.id} grantedScopes="${account.grantedScopes}" is missing tweet.write — refusing to post`);
    throw new TwitterPublishError(
      "AUTHORIZATION_ERROR",
      "This X (Twitter) connection doesn't have posting permission (tweet.write). Reconnect it after confirming the X app's User authentication settings are set to Read and write."
    );
  }
  return account;
}


const CONTENT_TYPE_TO_MEDIA = {
  "image/jpeg": { mediaType: "image/jpeg", mediaCategory: "tweet_image" },
  "image/png": { mediaType: "image/png", mediaCategory: "tweet_image" },
  "image/webp": { mediaType: "image/webp", mediaCategory: "tweet_image" },
  "image/gif": { mediaType: "image/gif", mediaCategory: "tweet_gif" },
  "video/mp4": { mediaType: "video/mp4", mediaCategory: "tweet_video" },
  "video/quicktime": { mediaType: "video/quicktime", mediaCategory: "tweet_video" },
  "video/webm": { mediaType: "video/webm", mediaCategory: "tweet_video" },
};

function resolveMediaTypeFromResponse(mediaRes, fallbackCategory) {
  const contentType = (mediaRes.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const mapped = CONTENT_TYPE_TO_MEDIA[contentType];
  if (mapped) return mapped;
  // Unknown/unsupported content-type — don't silently guess "image/jpeg"
  // or "video/mp4" as before; that produced confusing, unclassified
  // failures from X when the guess was wrong. Fail clearly instead.
  const category = fallbackCategory === "tweet_video" ? "video" : "image";
  const err = new Error(
    contentType
      ? `The promotion ${category}'s file type (${contentType}) isn't supported by X (Twitter).`
      : `Could not determine the promotion ${category}'s file type to upload to X (Twitter).`
  );
  err.code = "INVALID_MEDIA";
  throw err;
}

// Maps a resolved X media_type to a plausible filename extension so the
// multipart chunk sent to X carries a real Content-Type + filename instead
// of a generic, extensionless blob.
const EXT_BY_MEDIA_TYPE = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};

// Uploads media to X via the current v2 chunked upload endpoints
// (initialize/append/finalize/status), which works for both images and
// video/GIF with one code path 
async function uploadMediaToTwitter({ accessToken, mediaUrl, mediaCategory: fallbackCategory }) {
  const mediaRes = await fetch(mediaUrl);
  if (!mediaRes.ok) {
    throw new Error("Could not fetch the promotion media to upload to X (Twitter)");
  }
  const { mediaType, mediaCategory } = resolveMediaTypeFromResponse(mediaRes, fallbackCategory);
  const mediaBuffer = Buffer.from(await mediaRes.arrayBuffer());
  const totalBytes = mediaBuffer.length;

  console.log(`[twitter-publish] media fetched from ${mediaUrl}: contentType=${mediaRes.headers.get("content-type") || ""} resolvedMediaType=${mediaType} bytes=${totalBytes}`);

  // INIT — POST /2/media/upload/initialize, JSON body (not multipart/
  // urlencoded like the old v1.1 INIT command).
  const initRes = await fetch(`${MEDIA_API_BASE}/initialize`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      media_type: mediaType,
      total_bytes: totalBytes,
      media_category: mediaCategory,
    }),
  });
  if (!initRes.ok) await throwClassifiedError(initRes, "media initialize", "POST /2/media/upload/initialize");
  const initData = await initRes.json();
  const mediaId = initData.data?.id;
  if (!mediaId) throw new TwitterPublishError("INVALID_MEDIA", "X could not process this creative.");
  console.log(`[twitter-publish] media INIT ok: mediaId=${mediaId} mediaType=${mediaType} mediaCategory=${mediaCategory} totalBytes=${totalBytes}`);


  const ext = EXT_BY_MEDIA_TYPE[mediaType] || "bin";
  const CHUNK_SIZE = 4 * 1024 * 1024;
  let segmentIndex = 0;
  let bytesSent = 0;
  for (let offset = 0; offset < totalBytes; offset += CHUNK_SIZE) {
    const chunk = mediaBuffer.subarray(offset, Math.min(offset + CHUNK_SIZE, totalBytes));
    const form = new FormData();
    form.append("segment_index", String(segmentIndex));
    form.append("media", new Blob([chunk], { type: mediaType }), `chunk-${segmentIndex}.${ext}`);

    const appendRes = await fetch(`${MEDIA_API_BASE}/${mediaId}/append`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form,
    });
    if (!appendRes.ok) await throwClassifiedError(appendRes, "media append", `POST /2/media/upload/${mediaId}/append`);
    bytesSent += chunk.length;
    segmentIndex += 1;
  }
  console.log(`[twitter-publish] media APPEND ok: mediaId=${mediaId} segments=${segmentIndex} bytesSent=${bytesSent}/${totalBytes}`);

  // FINALIZE — POST /2/media/upload/{id}/finalize, no body required.
  const finalizeRes = await fetch(`${MEDIA_API_BASE}/${mediaId}/finalize`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!finalizeRes.ok) await throwClassifiedError(finalizeRes, "media finalize", `POST /2/media/upload/${mediaId}/finalize`);
  const finalizeData = await finalizeRes.json();
  console.log(`[twitter-publish] media FINALIZE ok: mediaId=${mediaId} response=${JSON.stringify(finalizeData.data || {})}`);

  // Images finish synchronously. Video/GIF process asynchronously —
  let processingInfo = finalizeData.data?.processing_info;
  let attempts = 0;
  while (processingInfo && processingInfo.state !== "succeeded" && attempts < 30) {
    if (processingInfo.state === "failed") {
      console.error(`[twitter-publish] media ${mediaId} failed processing on X:`, JSON.stringify(processingInfo));
      throw new TwitterPublishError("INVALID_MEDIA", "X could not process this creative.");
    }
    const waitSecs = processingInfo.check_after_secs || 3;
    await new Promise((resolve) => setTimeout(resolve, waitSecs * 1000));

    const statusRes = await fetch(
      `${MEDIA_API_BASE}?command=STATUS&media_id=${encodeURIComponent(mediaId)}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!statusRes.ok) await throwClassifiedError(statusRes, "media status", `GET /2/media/upload?command=STATUS&media_id=${mediaId}`);
    const statusData = await statusRes.json();
    processingInfo = statusData.data?.processing_info;
    console.log(`[twitter-publish] media STATUS poll ${attempts + 1}: mediaId=${mediaId} state=${processingInfo?.state || "none"}`);
    attempts += 1;
  }
  if (processingInfo && processingInfo.state !== "succeeded") {
    throw new Error("Timed out waiting for X to finish processing the media — try posting again in a minute");
  }

  return mediaId;
}

async function publishPromotionToTwitter(promotionId, accountId) {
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
        select: { url: true, fileType: true, fileName: true, caption: true, captionTwitter: true },
      },
    },
  });
  if (!promotion) throw new Error("Promotion not found");

  const version = await resolveCurrentVersion(promotion);

  const text = buildText(promotion, version);
  if (!text) {
    await markFailed(promotionId);
    throw new Error("Promotion has no caption, title, or description to post");
  }
  if (text.length > MAX_TWEET_LENGTH) {
    await markFailed(promotionId);
    throw new TwitterPublishError(
      "CONTENT_TOO_LONG",
      `This promotion's X (Twitter) caption is ${text.length} characters — X posts are limited to ${MAX_TWEET_LENGTH}. Shorten it in the X (Twitter) caption tab and try again.`
    );
  }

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

 
  let verifiedIdentity;
  try {
    const meRes = await fetch(`${API_BASE}/users/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!meRes.ok) {
      await throwClassifiedError(meRes, "users/me identity check", "GET /2/users/me");
    }
    const meData = await meRes.json();
    verifiedIdentity = meData.data;
  } catch (err) {
    await markFailed(promotionId);
    if (err instanceof TwitterPublishError) throw err;
    throw new TwitterPublishError("AUTHORIZATION_ERROR", "Could not verify the connected X (Twitter) account — it may need to be reconnected.");
  }

  if (!verifiedIdentity?.id || verifiedIdentity.id !== account.twitterUserId) {
    console.error(
      `[twitter-publish] promotion=${promotionId} clientId=${account.clientId} twitterAccountId=${account.id} ` +
      `IDENTITY MISMATCH: stored twitterUserId=${account.twitterUserId} but token resolved to twitterUserId=${verifiedIdentity?.id || "unknown"} — refusing to post`
    );
    await markFailed(promotionId);
    throw new TwitterPublishError(
      "FORBIDDEN_ACCOUNT",
      "This X (Twitter) connection no longer matches the expected account. Reconnect it and try again."
    );
  }

  console.log(
    `[twitter-publish] promotion=${promotionId} clientId=${account.clientId} twitterAccountId=${account.id} ` +
    `twitterUserId=${account.twitterUserId} username=${verifiedIdentity.username || account.username || ""} ` +
    `grantedScopes="${account.grantedScopes || "unknown"}" tokenType=OAuth2-UserContext identity verified before posting`
  );

  // Attaches media only for image/video 
  let mediaId = null;
  if (version && version.url) {
    if (version.fileType === "image") {
      try {
        mediaId = await uploadMediaToTwitter({
          accessToken,
          mediaUrl: version.url,
          mediaCategory: "tweet_image", // fallback only — actual type/category is detected from the fetched file itself
        });
      } catch (err) {
        await markFailed(promotionId);
        if (err instanceof TwitterPublishError) throw err;
        const wrapped = new Error(`Could not attach the promotion image to the X post: ${err.message}`);
        wrapped.code = err.code || "GENERIC_TWITTER_ERROR";
        throw wrapped;
      }
    } else if (version.fileType === "video") {
      try {
        mediaId = await uploadMediaToTwitter({
          accessToken,
          mediaUrl: version.url,
          mediaCategory: "tweet_video", // fallback only — actual type/category is detected from the fetched file itself
        });
      } catch (err) {
        await markFailed(promotionId);
        if (err instanceof TwitterPublishError) throw err;
        const wrapped = new Error(`Could not attach the promotion video to the X post: ${err.message}`);
        wrapped.code = err.code || "GENERIC_TWITTER_ERROR";
        throw wrapped;
      }
    } else if (["pdf", "html", "file"].includes(version.fileType)) {
      await markFailed(promotionId);
      throw new TwitterPublishError(
        "UNSUPPORTED_MEDIA",
        "X (Twitter) only supports image or video posts — PDF, HTML, and other file creatives can't be attached. Post as text-only, or attach an image/video instead."
      );
    }
  }

  const postBody = { text };
  if (mediaId) postBody.media = { media_ids: [mediaId] };

  // Safe request log — application ids, X account id/username, and the
  // endpoint being called only. Never the access token, never raw text.
  console.log(
    `[twitter-publish] promotion=${promotionId} clientId=${account.clientId} twitterAccountId=${account.id} ` +
    `twitterUserId=${account.twitterUserId} username=${account.username || ""} endpoint=POST /2/tweets hasMedia=${Boolean(mediaId)}`
  );

  let postRes;
  try {
    postRes = await fetch(`${API_BASE}/tweets`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(postBody),
    });
  } catch (err) {
    console.error(`[twitter-publish] promotion ${promotionId}: network error:`, err.message);
    await markFailed(promotionId);
    throw new Error("Could not reach X (Twitter) — please try again");
  }

  if (!postRes.ok) {
    let errData = {};
    try { errData = await postRes.json(); } catch { /* body may be empty */ }
    // Full sanitized X response (status/title/detail/type/errors[]/request id)
    // logged server-side for real debugging
    const requestId = requestIdFrom(postRes);
    console.error(
      `[twitter-publish] promotion=${promotionId} clientId=${account.clientId} twitterAccountId=${account.id} ` +
      `endpoint=POST /2/tweets status=${postRes.status} requestId=${requestId || ""} ` +
      `body=${JSON.stringify(errData)}`
    );
    await markFailed(promotionId);
    const { code, message } = classifyTwitterError(errData, postRes.status);
    throw new TwitterPublishError(code, message, {
      endpoint: "POST /2/tweets",
      status: postRes.status,
      requestId,
      body: errData,
    });
  }

  const postData = await postRes.json();
  const postId = postData.data?.id || null;
  if (!postId) {
    await markFailed(promotionId);
    throw new TwitterPublishError("GENERIC_TWITTER_ERROR", "X did not confirm this post.");
  }

  await prisma.promotion.update({
    where: { id: promotionId },
    data: {
      twitterAccountId: account.id,
      twitterPostId: postId,
      twitterPostStatus: "Posted",
      twitterPostedAt: new Date(),
    },
  });

  return { postId, accountId: account.id };
}

module.exports = { publishPromotionToTwitter, TwitterPublishError };