// Website Authority — Crawly domain-authority + spam-score.
//
// Reuses the ONE existing Crawly integration (crawlyBacklinks.js): same
// CRAWLY_API_KEY from the server env, same Bearer auth, same timeout and
// error mapping. The key never leaves the backend.
//
// Only reports metrics Crawly actually returns. A missing metric stays
// null (shown as "N/A" in the UI) — it is never converted to 0.

const {
  normalizeDomain,
  fetchCrawlyJson,
  getCrawlyApiKey,
  httpError,
  isPlainObject,
  toInt,
  toFloat,
  firstDefined,
} = require("./crawlyBacklinks");

const CRAWLY_BASE = "https://www.getcrawly.com/api/v1";
const CRAWLY_DOMAIN_AUTHORITY_ENDPOINT = `${CRAWLY_BASE}/domain-authority`;
const CRAWLY_SPAM_SCORE_ENDPOINT = `${CRAWLY_BASE}/spam-score`;
// Two calls run in parallel, so the whole check stays under the frontend's
// 15s request window.
const CRAWLY_AUTHORITY_TIMEOUT_MS = 12000;

function toLabel(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, 40) : null;
}

const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

// Project website URL → Crawly domain. Returns null for anything Crawly
// can't meaningfully score (empty, unparsable, no TLD, bare IP).
function authorityDomainFromWebsiteUrl(websiteUrl) {
  const domain = normalizeDomain(websiteUrl);
  if (!domain) return null;
  if (IPV4_RE.test(domain)) return null;
  const tld = domain.split(".").pop();
  if (!/^[a-z]{2,63}$/.test(tld) && !/^xn--[a-z0-9-]+$/.test(tld)) return null;
  return domain;
}

// Crawly echoes the domain it scored. If it scored something else, the
// data does not belong to this project — reject instead of saving it.
function assertSameDomain(payload, requested, label) {
  if (typeof payload.domain !== "string" || !payload.domain.trim()) return;
  const returned = normalizeDomain(payload.domain);
  if (returned && returned !== requested) {
    throw httpError(
      `Crawly returned ${label} data for a different domain (${returned}). Nothing was saved.`,
      502,
      "CRAWLY_DOMAIN_MISMATCH"
    );
  }
}

// GET /api/v1/domain-authority
// { domain, summary: { referring_domains, total_links },
//   score: { harmonic_rank, harmonic_score, pagerank_rank, host_count } }
function parseDomainAuthorityPayload(payload, domain) {
  if (!isPlainObject(payload)) {
    throw httpError("Crawly returned an unexpected authority response.", 502, "CRAWLY_UNEXPECTED_RESPONSE");
  }
  assertSameDomain(payload, domain, "authority");

  const summary = [payload.summary, payload];
  const score = [payload.score, payload];

  // Crawly's own "authority_score" if it sends one, otherwise its
  // harmonic_score (what the existing Backlinks integration already treats
  // as the authority score). The source is stored so the UI can say which.
  let authorityScore = firstDefined([payload, payload.score, payload.summary], ["authority_score"], toFloat);
  let authorityScoreSource = authorityScore != null ? "authority_score" : null;
  if (authorityScore == null) {
    authorityScore = firstDefined(score, ["harmonic_score"], toFloat);
    if (authorityScore != null) authorityScoreSource = "harmonic_score";
  }

  const parsed = {
    authorityScore,
    authorityScoreSource,
    referringDomains: firstDefined(summary, ["referring_domains"], toInt),
    totalBacklinks: firstDefined(summary, ["total_links", "total_backlinks"], toInt),
    harmonicRank: firstDefined(score, ["harmonic_rank"], toInt),
    pageRankRank: firstDefined(score, ["pagerank_rank"], toInt),
    hostCount: firstDefined(score, ["host_count"], toInt),
  };

  const hasAnyMetric = ["authorityScore", "referringDomains", "totalBacklinks", "harmonicRank", "pageRankRank"]
    .some((k) => parsed[k] != null);
  if (!hasAnyMetric) {
    throw httpError(
      "Crawly returned no authority metrics for this domain. Previous data was kept.",
      502,
      "CRAWLY_NO_DATA"
    );
  }
  return parsed;
}

// GET /api/v1/spam-score
// { domain, spam_score: 0-100, risk: "Very Low", signals: {...} }
function parseSpamScorePayload(payload, domain) {
  if (!isPlainObject(payload)) {
    throw httpError("Crawly returned an unexpected spam-score response.", 502, "CRAWLY_UNEXPECTED_RESPONSE");
  }
  assertSameDomain(payload, domain, "spam-score");
  let spamScore = firstDefined([payload], ["spam_score"], toFloat);
  if (spamScore != null && (spamScore < 0 || spamScore > 100)) spamScore = null;
  return {
    spamScore,
    spamRisk: toLabel(payload.risk ?? payload.spam_risk),
  };
}

function crawlyUrl(endpoint, domain) {
  return `${endpoint}?domain=${encodeURIComponent(domain)}`;
}

// Crawly sometimes answers a transient HTTP 5xx (non-JSON body). Retry ONCE,
// but only when the first attempt failed quickly — so the whole check still
// fits inside the frontend's 15s request window. Never retries 4xx / 429
// (auth or quota problems won't fix themselves, and retries burn quota).
const RETRYABLE_CODES = new Set(["CRAWLY_SERVER_ERROR", "CRAWLY_UNREACHABLE"]);
const RETRY_IF_FAILED_WITHIN_MS = 4000;
const RETRY_DELAY_MS = 1200;
const RETRY_TIMEOUT_MS = 8000;

// Every attempt is recorded in `trace` (endpoint, domain, HTTP status,
// time, Crawly's own error body — never the key) so a failure says exactly
// WHICH request failed and WHAT Crawly answered.
function traceEntry(endpoint, domain, attempt, outcome) {
  return {
    endpoint,
    domain,
    attempt,
    ok: !outcome.error,
    httpStatus: outcome.error ? outcome.error.upstreamStatus ?? null : outcome.status,
    elapsedMs: outcome.error ? outcome.error.elapsedMs ?? null : outcome.elapsedMs,
    code: outcome.error ? outcome.error.code || null : null,
    crawlyResponse: outcome.error ? outcome.error.upstreamBody || outcome.error.networkError || null : null,
  };
}

async function fetchCrawlyJsonWithRetry(url, domain, apiKey, opts, trace) {
  const endpoint = opts.logContext.endpoint;
  const startedAt = Date.now();
  try {
    const out = await fetchCrawlyJson(url, domain, apiKey, opts);
    trace.push(traceEntry(endpoint, domain, 1, { status: out.diagnostics.httpStatus, elapsedMs: out.diagnostics.elapsedMs }));
    return out;
  } catch (err) {
    trace.push(traceEntry(endpoint, domain, 1, { error: err }));
    const elapsed = Date.now() - startedAt;
    if (!RETRYABLE_CODES.has(err && err.code) || elapsed > RETRY_IF_FAILED_WITHIN_MS) throw err;
    console.warn("[crawly] retrying once", JSON.stringify({ domain, ...opts.logContext, code: err.code, elapsedMs: elapsed }));
    await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
    try {
      const out = await fetchCrawlyJson(url, domain, apiKey, {
        ...opts, timeoutMs: RETRY_TIMEOUT_MS, logContext: { ...opts.logContext, attempt: 2 },
      });
      trace.push(traceEntry(endpoint, domain, 2, { status: out.diagnostics.httpStatus, elapsedMs: out.diagnostics.elapsedMs }));
      return out;
    } catch (err2) {
      trace.push(traceEntry(endpoint, domain, 2, { error: err2 }));
      throw err2;
    }
  }
}

// Exactly two Crawly requests per check (domain-authority + spam-score),
// in parallel. /backlinks is NOT called here — the detailed list lives on
// the Backlinks page and would cost extra quota for nothing shown here.
async function fetchCrawlyAuthority(domain) {
  const apiKey = getCrawlyApiKey();
  if (!apiKey) {
    throw httpError("Website Authority is not configured: set CRAWLY_API_KEY on the server.", 500, "CRAWLY_NOT_CONFIGURED");
  }

  const opts = { timeoutMs: CRAWLY_AUTHORITY_TIMEOUT_MS };
  const trace = [];
  const [daResult, spamResult] = await Promise.allSettled([
    fetchCrawlyJsonWithRetry(crawlyUrl(CRAWLY_DOMAIN_AUTHORITY_ENDPOINT, domain), domain, apiKey, {
      ...opts, logContext: { endpoint: "domain-authority" },
    }, trace),
    fetchCrawlyJsonWithRetry(crawlyUrl(CRAWLY_SPAM_SCORE_ENDPOINT, domain), domain, apiKey, {
      ...opts, logContext: { endpoint: "spam-score" },
    }, trace),
  ]);
  console.log("[crawly] authority trace", JSON.stringify(trace));

  // Domain authority is the primary data. If it failed, the whole check
  // failed: nothing is saved and the previous valid record stays current.
  // The error names the failing endpoint and carries the full trace.
  if (daResult.status === "rejected") {
    const err = daResult.reason;
    const status = err.upstreamStatus ? ` (HTTP ${err.upstreamStatus})` : "";
    if (err.code === "CRAWLY_SERVER_ERROR" || err.code === "CRAWLY_UNEXPECTED_RESPONSE") {
      err.message = `Crawly's domain-authority request failed for ${domain}${status}. ` +
        (err.upstreamBody ? `Crawly said: "${String(err.upstreamBody).slice(0, 160)}". ` : "") +
        "This error comes from Crawly's server, not from your project data. Previously saved data is unchanged.";
    }
    err.endpoint = "domain-authority";
    err.trace = trace;
    throw err;
  }
  let authority;
  try {
    authority = parseDomainAuthorityPayload(daResult.value.payload, domain);
  } catch (err) {
    err.endpoint = "domain-authority";
    err.trace = trace;
    throw err;
  }

  // Spam score is secondary. If only it failed, the authority metrics are
  // still real and saved, and the spam fields are explicitly marked as
  // failed for THIS check (shown as unavailable, never as 0).
  let spam = { spamScore: null, spamRisk: null };
  let spamStatus = "ok";
  let spamError = null;
  let rawSpam = null;
  if (spamResult.status === "rejected") {
    spamStatus = "error";
    spamError = spamResult.reason?.message || "Spam score request failed.";
  } else {
    try {
      spam = parseSpamScorePayload(spamResult.value.payload, domain);
      rawSpam = spamResult.value.payload;
    } catch (err) {
      spamStatus = "error";
      spamError = err.message;
    }
  }

  return {
    ...authority,
    ...spam,
    spamStatus,
    spamError: spamError ? String(spamError).slice(0, 300) : null,
    rawAuthority: daResult.value.payload,
    rawSpam,
    trace,
  };
}

module.exports = {
  fetchCrawlyAuthority,
  authorityDomainFromWebsiteUrl,
  parseDomainAuthorityPayload,
  parseSpamScorePayload,
  CRAWLY_DOMAIN_AUTHORITY_ENDPOINT,
  CRAWLY_SPAM_SCORE_ENDPOINT,
};
