// Open PageRank bulk scoring for the Backlinks module.
//
// Same API, same OPEN_PAGERANK_API_KEY and same endpoint that Website
// Authority uses (openPageRank.js) — but a separate function, so the
// Website Authority code path is not touched.
//
// One POST scores up to 100 domains:
//   POST https://openpagerank.keywordseverywhere.com/v1/domains/bulk
//   { "domains": [...] }
// → { as_of, count, results: [{ domain, found, open_page_rank, rank, referring_domains }], invalid }

const { normalizeDomain, httpError, isPlainObject, toInt, toFloat } = require("./crawlyBacklinks");
const { getOpenPageRankKey, OPR_ENDPOINT } = require("./openPageRank");

const OPR_BULK_MAX = 100;

async function scoreDomainsOpenPageRank(domains, { timeoutMs = 8000 } = {}) {
  const key = getOpenPageRankKey();
  if (!key) {
    throw httpError("Open PageRank is not configured: set OPEN_PAGERANK_API_KEY on the server.", 500, "OPR_NOT_CONFIGURED");
  }
  const list = [...new Set(domains.filter(Boolean))].slice(0, OPR_BULK_MAX);
  if (!list.length) return { asOf: null, byDomain: new Map() };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetch(OPR_ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ domains: list }),
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === "AbortError") throw httpError("Open PageRank took too long to respond.", 504, "OPR_TIMEOUT");
    throw httpError("Could not reach Open PageRank.", 502, "OPR_UNREACHABLE");
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text().catch(() => "");
  let payload = null;
  try { payload = text ? JSON.parse(text) : null; } catch { payload = null; }

  if (!response.ok) {
    console.warn("[opr-bulk] error response", JSON.stringify({ httpStatus: response.status, domains: list.length }));
    if (response.status === 401 || response.status === 403) {
      throw Object.assign(httpError("Open PageRank rejected the API key. Check OPEN_PAGERANK_API_KEY on the server.", 502, "OPR_AUTH_FAILED"), { upstreamStatus: response.status });
    }
    if (response.status === 429) {
      throw Object.assign(httpError("Open PageRank monthly limit reached.", 429, "OPR_RATE_LIMITED"), { upstreamStatus: response.status });
    }
    throw Object.assign(httpError(`Open PageRank request failed (HTTP ${response.status}).`, 502, "OPR_SERVER_ERROR"), { upstreamStatus: response.status });
  }
  if (!isPlainObject(payload) || !Array.isArray(payload.results)) {
    throw httpError("Open PageRank returned an unexpected response.", 502, "OPR_UNEXPECTED_RESPONSE");
  }

  const byDomain = new Map();
  for (const r of payload.results) {
    if (!isPlainObject(r)) continue;
    const d = normalizeDomain(r.domain);
    if (!d) continue;
    const found = r.found === true;
    byDomain.set(d, {
      found,
      openPageRank: found ? toFloat(r.open_page_rank) : null,
      rank: found ? toInt(r.rank) : null,
      referringDomains: found ? toInt(r.referring_domains) : null,
    });
  }
  return { asOf: typeof payload.as_of === "string" ? payload.as_of : null, byDomain };
}

// Open PageRank is 0–10. Bucket it into the quality labels the Backlinks
// page already groups by. Not found / no score → null ("Not rated").
function ratingFromOpenPageRank(score) {
  if (score == null) return null;
  if (score >= 6) return "High";
  if (score >= 3) return "Medium";
  return "Low";
}

module.exports = { scoreDomainsOpenPageRank, ratingFromOpenPageRank, OPR_BULK_MAX };
