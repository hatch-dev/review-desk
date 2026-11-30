// Open PageRank (Keywords Everywhere) — fallback authority source for
// Website Authority when Crawly is unavailable.
//
// POST https://openpagerank.keywordseverywhere.com/v1/domains/bulk
//   Authorization: Bearer <OPEN_PAGERANK_API_KEY>
//   { "domains": ["example.com"] }
// → { as_of, count, results: [{ domain, found, open_page_rank, rank,
//      referring_domains, history }], invalid: [] }
//
// Only reports what Open PageRank returns. It has no spam score and no
// total-backlinks count — those stay null (shown as N/A), never 0.
// "found": false is a real answer ("not in the index"), not an error.
// The key stays on the server and is never logged.

const { normalizeDomain, httpError, isPlainObject, toInt, toFloat } = require("./crawlyBacklinks");

const OPR_ENDPOINT = "https://openpagerank.keywordseverywhere.com/v1/domains/bulk";
const OPR_TIMEOUT_MS = 10000;

function getOpenPageRankKey() {
  return (process.env.OPEN_PAGERANK_API_KEY || "").trim();
}

function snippet(text, key) {
  let s = String(text || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
  if (key) s = s.split(key).join("[hidden]");
  return s || "(empty body)";
}

function parseAsOf(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(value)) return null;
  const d = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

async function fetchOpenPageRank(domain, { timeoutMs = OPR_TIMEOUT_MS } = {}) {
  const key = getOpenPageRankKey();
  if (!key) {
    throw httpError("Open PageRank is not configured: set OPEN_PAGERANK_API_KEY on the server.", 500, "OPR_NOT_CONFIGURED");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();
  let response;
  try {
    response = await fetch(OPR_ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ domains: [domain] }),
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === "AbortError") {
      throw Object.assign(httpError("Open PageRank took too long to respond.", 504, "OPR_TIMEOUT"), { elapsedMs: Date.now() - startedAt });
    }
    throw Object.assign(httpError("Could not reach Open PageRank.", 502, "OPR_UNREACHABLE"), { networkError: err.cause?.code || err.message });
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text().catch(() => "");
  let payload = null;
  try { payload = text ? JSON.parse(text) : null; } catch { payload = null; }
  const elapsedMs = Date.now() - startedAt;
  const info = { endpoint: "openpagerank", domain, httpStatus: response.status, elapsedMs };

  if (!response.ok) {
    const body = snippet(payload ? JSON.stringify(payload) : text, key);
    console.warn("[opr] error response", JSON.stringify({ ...info, body }));
    const extra = { upstreamStatus: response.status, upstreamBody: body, elapsedMs };
    if (response.status === 401 || response.status === 403) {
      throw Object.assign(httpError("Open PageRank rejected the API key. Check OPEN_PAGERANK_API_KEY on the server.", 502, "OPR_AUTH_FAILED"), extra);
    }
    if (response.status === 429) {
      throw Object.assign(httpError("Open PageRank monthly limit reached. Please try again later.", 429, "OPR_RATE_LIMITED"), extra);
    }
    throw Object.assign(httpError(`Open PageRank request failed (HTTP ${response.status}).`, 502, "OPR_SERVER_ERROR"), extra);
  }

  if (!isPlainObject(payload) || !Array.isArray(payload.results)) {
    console.warn("[opr] unexpected response", JSON.stringify({ ...info, body: snippet(text, key) }));
    throw httpError("Open PageRank returned an unexpected response.", 502, "OPR_UNEXPECTED_RESPONSE");
  }

  // Only accept the row for the exact domain we asked about.
  const row = payload.results.find((r) => isPlainObject(r) && normalizeDomain(r.domain) === domain);
  if (!row) {
    const invalid = Array.isArray(payload.invalid) && payload.invalid.length;
    console.warn("[opr] domain missing from response", JSON.stringify({ ...info, invalid: payload.invalid || null }));
    throw httpError(
      invalid ? `Open PageRank rejected "${domain}" as an invalid domain.` : "Open PageRank returned no result for this domain.",
      502,
      invalid ? "OPR_INVALID_DOMAIN" : "OPR_UNEXPECTED_RESPONSE"
    );
  }

  const found = row.found === true;
  const result = {
    found,
    openPageRank: found ? toFloat(row.open_page_rank) : null,
    oprRank: found ? toInt(row.rank) : null,
    referringDomains: found ? toInt(row.referring_domains) : null,
    dataAsOf: parseAsOf(payload.as_of),
    raw: { as_of: payload.as_of ?? null, result: { ...row, history: undefined } },
  };
  console.log("[opr] ok", JSON.stringify({ ...info, found, openPageRank: result.openPageRank, asOf: payload.as_of ?? null }));
  return result;
}

module.exports = { fetchOpenPageRank, getOpenPageRankKey, OPR_ENDPOINT };
