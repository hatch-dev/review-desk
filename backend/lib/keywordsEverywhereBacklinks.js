// Backlinks list — Keywords Everywhere "Get Domain Backlinks".
//
// POST https://api.keywordseverywhere.com/v1/get_domain_backlinks
//   Authorization: Bearer <KEYWORDS_EVERYWHERE_API_KEY>
//   form body: domain=<domain>&num=<1..10000>
// → { data: [{ anchor_text, domain_source, domain_target, url_source, url_target }],
//     credits_consumed, time_taken }
//
// Cost: 1 credit per backlink returned. Needs a Gold or Platinum plan
// (402 otherwise). This is the MAIN Keywords Everywhere API key — not the
// Open PageRank key (opr_live_...), which has no backlinks endpoint.
// The key stays on the server and is never logged.

const { normalizeDomain, httpError, isPlainObject } = require("./crawlyBacklinks");

const KE_BACKLINKS_ENDPOINT = "https://api.keywordseverywhere.com/v1/get_domain_backlinks";
const KE_DEFAULT_LIMIT = 100;
const KE_MAX_LIMIT = 1000;
const KE_TIMEOUT_MS = 9000;
const MAX_INT = 2147483647;

function getKeywordsEverywhereKey() {
  return (process.env.KEYWORDS_EVERYWHERE_API_KEY || "").trim();
}

// How many backlinks to request per search (= credits spent per search).
function getBacklinksLimit() {
  const n = parseInt(process.env.KE_BACKLINKS_LIMIT || "", 10);
  if (!Number.isFinite(n) || n < 1) return KE_DEFAULT_LIMIT;
  return Math.min(n, KE_MAX_LIMIT);
}

function snippet(text, key) {
  let s = String(text || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
  if (key) s = s.split(key).join("[hidden]");
  return s || "(empty body)";
}

function upstreamMessage(payload) {
  if (!isPlainObject(payload)) return "";
  const parts = [payload.message, payload.description].filter((v) => typeof v === "string" && v.trim());
  return parts.join(" — ").slice(0, 200);
}

// Links → one row per source domain (same shape the Backlinks page already
// stores: sourceDomain + linkCount). linkCount = links from that domain in
// THIS result, not a global total.
function groupBySourceDomain(items, targetDomain) {
  const byDomain = new Map();
  let invalid = 0;
  for (const item of items) {
    if (!isPlainObject(item)) { invalid += 1; continue; }
    const source = normalizeDomain(item.domain_source || item.url_source);
    if (!source || source === targetDomain) { invalid += 1; continue; }
    const row = byDomain.get(source) || { sourceDomain: source, linkCount: 0, sampleUrl: null, sampleAnchor: null };
    row.linkCount = Math.min(row.linkCount + 1, MAX_INT);
    if (!row.sampleUrl && typeof item.url_source === "string") row.sampleUrl = item.url_source.slice(0, 500);
    if (!row.sampleAnchor && typeof item.anchor_text === "string" && item.anchor_text.trim()) {
      row.sampleAnchor = item.anchor_text.trim().slice(0, 200);
    }
    byDomain.set(source, row);
  }
  return { rows: [...byDomain.values()], invalid };
}

async function fetchKeywordsEverywhereBacklinks(domain, { timeoutMs = KE_TIMEOUT_MS, num = getBacklinksLimit() } = {}) {
  const key = getKeywordsEverywhereKey();
  if (!key) {
    throw httpError("Keywords Everywhere is not configured: set KEYWORDS_EVERYWHERE_API_KEY on the server.", 500, "KE_NOT_CONFIGURED");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();
  let response;
  try {
    response = await fetch(KE_BACKLINKS_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ domain, num: String(num) }).toString(),
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === "AbortError") {
      throw httpError("Keywords Everywhere took too long to respond. Please try again.", 504, "KE_TIMEOUT");
    }
    throw Object.assign(httpError("Could not reach Keywords Everywhere.", 502, "KE_UNREACHABLE"), {
      networkError: err.cause?.code || err.message,
    });
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text().catch(() => "");
  let payload = null;
  try { payload = text ? JSON.parse(text) : null; } catch { payload = null; }
  const elapsedMs = Date.now() - startedAt;
  const info = { endpoint: "ke-domain-backlinks", domain, num, httpStatus: response.status, elapsedMs };

  if (!response.ok) {
    const body = snippet(payload ? JSON.stringify(payload) : text, key);
    console.warn("[ke-backlinks] error response", JSON.stringify({ ...info, body }));
    const extra = { upstreamStatus: response.status, upstreamBody: body };
    const detail = upstreamMessage(payload);
    if (response.status === 401 || response.status === 403) {
      throw Object.assign(httpError("Keywords Everywhere rejected the API key. Check KEYWORDS_EVERYWHERE_API_KEY on the server.", 502, "KE_AUTH_FAILED"), extra);
    }
    if (response.status === 402) {
      throw Object.assign(httpError(
        `Keywords Everywhere backlinks need a Gold/Platinum plan with enough credits${detail ? ` (${detail})` : ""}.`,
        402,
        "KE_PAYMENT_REQUIRED"
      ), extra);
    }
    if (response.status === 429) {
      throw Object.assign(httpError("Keywords Everywhere rate limit reached. Please try again later.", 429, "KE_RATE_LIMITED"), extra);
    }
    if (response.status === 400) {
      throw Object.assign(httpError(detail ? `Keywords Everywhere rejected the request: ${detail}` : "Keywords Everywhere rejected the request (400).", 502, "KE_BAD_REQUEST"), extra);
    }
    throw Object.assign(httpError(`Keywords Everywhere request failed (HTTP ${response.status}).`, 502, "KE_SERVER_ERROR"), extra);
  }

  if (!isPlainObject(payload) || !Array.isArray(payload.data)) {
    console.warn("[ke-backlinks] unexpected response", JSON.stringify({ ...info, body: snippet(text, key) }));
    throw httpError("Keywords Everywhere returned an unexpected response.", 502, "KE_UNEXPECTED_RESPONSE");
  }

  const { rows, invalid } = groupBySourceDomain(payload.data, domain);
  const result = {
    rows,
    rawRecordCount: payload.data.length,
    invalidRecords: invalid,
    requestedLimit: num,
    // Fewer links than asked for → this is everything KE has for the domain.
    isCompleteList: payload.data.length < num,
    creditsConsumed: Number.isFinite(payload.credits_consumed) ? payload.credits_consumed : null,
    raw: {
      credits_consumed: payload.credits_consumed ?? null,
      time_taken: payload.time_taken ?? null,
      data: payload.data.slice(0, KE_MAX_LIMIT),
    },
  };
  console.log("[ke-backlinks] ok", JSON.stringify({
    ...info, links: result.rawRecordCount, domains: rows.length, invalid, credits: result.creditsConsumed,
  }));
  return result;
}

module.exports = {
  fetchKeywordsEverywhereBacklinks,
  getKeywordsEverywhereKey,
  getBacklinksLimit,
  groupBySourceDomain,
  KE_BACKLINKS_ENDPOINT,
};
