const CRAWLY_BACKLINKS_ENDPOINT = "https://www.getcrawly.com/api/v1/backlinks";
const CRAWLY_TIMEOUT_MS = 12000;
// Pagination only if response advertises
const CRAWLY_MAX_PAGES = 50;
const CRAWLY_MAX_TOTAL_MS = 60000;
const MAX_INT = 2147483647;

function httpError(message, status, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function getCrawlyApiKey() {
  return (process.env.CRAWLY_API_KEY || "").trim();
}

function normalizeDomain(rawUrl) {
  const value = String(rawUrl || "").trim();
  if (!value) return null;
  const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  let hostname;
  try {
    hostname = new URL(withScheme).hostname;
  } catch {
    return null;
  }
  hostname = hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  if (!hostname || !hostname.includes(".")) return null;
  if (!/^[a-z0-9.-]+$/.test(hostname)) return null;
  if (hostname.split(".").some((part) => !part || part.startsWith("-") || part.endsWith("-"))) return null;
  return hostname;
}

function isPlainObject(value) {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function toInt(value) {
  let n = null;
  if (typeof value === "number" && Number.isFinite(value)) n = value;
  else if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) n = Number(value);
  if (n == null) return null;
  const rounded = Math.round(n);
  if (rounded < 0 || rounded > MAX_INT) return null;
  return rounded;
}

function toFloat(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function firstDefined(sources, keys, convert) {
  for (const source of sources) {
    if (!isPlainObject(source)) continue;
    for (const key of keys) {
      if (source[key] === undefined || source[key] === null) continue;
      const value = convert(source[key]);
      if (value != null) return value;
    }
  }
  return null;
}

function toBool(value) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    if (value.toLowerCase() === "true") return true;
    if (value.toLowerCase() === "false") return false;
  }
  return null;
}

function toLabel(value) {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed.slice(0, 50) : null;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function describeShape(value, depth = 0) {
  if (Array.isArray(value)) {
    const first = value.length ? describeShape(value[0], depth + 1) : "empty";
    return { type: "array", length: value.length, item: first };
  }
  if (isPlainObject(value)) {
    if (depth >= 3) return "object";
    const out = {};
    for (const key of Object.keys(value)) out[key] = describeShape(value[key], depth + 1);
    return out;
  }
  return value === null ? "null" : typeof value;
}

// First ~200 chars of a non-JSON Crawly body, whitespace collapsed, API key
// redacted — enough to tell an HTML gateway page from a crash message.
function safeBodySnippet(text, apiKey) {
  if (!text) return "(empty body)";
  let snippet = String(text).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
  if (apiKey) snippet = snippet.split(apiKey).join("[hidden]");
  return snippet || "(markup only)";
}

function safeUpstreamMessage(payload, apiKey) {
  let msg = "";
  if (isPlainObject(payload)) {
    const raw = payload.error?.message || payload.error || payload.message;
    if (typeof raw === "string") msg = raw;
  }
  if (!msg || msg.length > 200) return "";
  if (apiKey) msg = msg.split(apiKey).join("[hidden]");
  return msg;
}

// Reads data.backlinks.backlinks array
function extractBacklinkList(payload) {
  const block = payload.backlinks;
  if (isPlainObject(block)) {
    const items = Array.isArray(block.backlinks) ? block.backlinks : Array.isArray(block.rows) ? block.rows : null;
    if (!items) return null;
    return {
      items,
      listedTotal: toInt(block.total),
      limit: toInt(block.limit),
      offset: toInt(block.offset),
    };
  }
  if (Array.isArray(block)) {
    return { items: block, listedTotal: null, limit: null, offset: null };
  }
  if (block === undefined || block === null) {
    const summary = isPlainObject(payload.summary) ? payload.summary : {};
    const domains = toInt(payload.referring_domains ?? summary.referring_domains);
    if (domains === 0) return { items: [], listedTotal: 0, limit: null, offset: null };
  }
  return null;
}

function parseBacklinkRow(item) {
  if (!isPlainObject(item)) return null;
  const rawDomain = item.source_domain ?? item.referring_domain ?? item.domain;
  const sourceDomain = typeof rawDomain === "string" ? rawDomain.trim().toLowerCase() : "";
  if (!sourceDomain) return null;
  return {
    sourceDomain,
    linkCount: toInt(item.link_count ?? item.links),
    domainRating: toLabel(item.domain_rating ?? item.quality ?? item.rating),
    pageRankRank: toInt(item.pagerank_rank),
    harmonicRank: toInt(item.harmonic_rank),
    isSuspicious: toBool(item.is_suspicious),
    isToxic: toBool(item.is_toxic),
  };
}

function minRank(a, b) {
  if (a == null) return b;
  if (b == null) return a;
  return Math.min(a, b);
}

function orBool(a, b) {
  if (a == null) return b;
  if (b == null) return a;
  return a || b;
}

// Merge duplicates, never drop links
function mergeRowInto(byDomain, order, row) {
  const existing = byDomain.get(row.sourceDomain);
  if (!existing) {
    const copy = { ...row };
    byDomain.set(row.sourceDomain, copy);
    order.push(copy);
    return false;
  }
  if (existing.linkCount == null) existing.linkCount = row.linkCount;
  else if (row.linkCount != null) existing.linkCount = Math.min(existing.linkCount + row.linkCount, MAX_INT);
  existing.domainRating = existing.domainRating ?? row.domainRating;
  existing.pageRankRank = minRank(existing.pageRankRank, row.pageRankRank);
  existing.harmonicRank = minRank(existing.harmonicRank, row.harmonicRank);
  existing.isSuspicious = orBool(existing.isSuspicious, row.isSuspicious);
  existing.isToxic = orBool(existing.isToxic, row.isToxic);
  return true;
}

function parseCrawlyPayload(payload) {
  if (!isPlainObject(payload)) {
    throw httpError("Crawly returned an unexpected response format.", 502, "CRAWLY_UNEXPECTED_RESPONSE");
  }

  const list = extractBacklinkList(payload);
  if (!list) {
    throw httpError("Crawly returned an unexpected response format.", 502, "CRAWLY_UNEXPECTED_RESPONSE");
  }

  const byDomain = new Map();
  const rows = [];
  let invalidRecords = 0;
  let mergedDuplicates = 0;
  for (const item of list.items) {
    const row = parseBacklinkRow(item);
    if (!row) {
      invalidRecords += 1;
      continue;
    }
    if (mergeRowInto(byDomain, rows, row)) mergedDuplicates += 1;
  }

  if (list.items.length > 0 && rows.length === 0) {
    throw httpError("Crawly returned backlink records without source domains.", 502, "CRAWLY_UNEXPECTED_RESPONSE");
  }

  const top = [payload];
  const summary = [payload.summary, payload];
  const score = [payload.score, payload];

  return {
    rows,
    rawRecordCount: list.items.length,
    invalidRecords,
    mergedDuplicates,
    totalBacklinks: firstDefined(summary, ["total_links"], toInt),
    totalReferringDomains: firstDefined(summary, ["referring_domains"], toInt),
    authorityScore: firstDefined([...top, payload.score], ["authority_score", "harmonic_score"], toFloat),
    listedReferringDomains: list.listedTotal,
    listLimit: list.limit,
    listOffset: list.offset,
    harmonicRank: firstDefined(score, ["harmonic_rank"], toInt),
    pageRankRank: firstDefined(score, ["pagerank_rank"], toInt),
    hostCount: firstDefined(score, ["host_count"], toInt),
  };
}

async function fetchCrawlyPage(domain, apiKey, pageParams) {
  let url = `${CRAWLY_BACKLINKS_ENDPOINT}?domain=${encodeURIComponent(domain)}`;
  if (pageParams) url += `&limit=${pageParams.limit}&offset=${pageParams.offset}`;
  return fetchCrawlyJson(url, domain, apiKey, {
    unreachableMessage: "Could not reach the Crawly backlinks service.",
    logContext: { pageParams: pageParams || null },
  });
}

// Shared Crawly GET (auth header, timeout, error mapping). Used by the
// backlinks fetcher above and by crawlyAuthority.js — one integration,
// one API key, never sent anywhere but the Crawly host.
async function fetchCrawlyJson(url, domain, apiKey, {
  timeoutMs = CRAWLY_TIMEOUT_MS,
  unreachableMessage = "Could not reach the Crawly service.",
  logContext = {},
} = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();
  // Attach what Crawly actually answered to every thrown error, so callers
  // can report exactly which request failed and why (never the API key).
  const fail = (err, extra = {}) => Object.assign(err, { elapsedMs: Date.now() - startedAt, ...extra });

  let response;
  try {
    response = await fetch(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === "AbortError") {
      throw fail(httpError("Crawly took too long to respond. Please try again.", 504, "CRAWLY_TIMEOUT"), { upstreamStatus: null });
    }
    console.warn("[crawly] network error", JSON.stringify({ domain, ...logContext, cause: err.cause?.code || err.message }));
    throw fail(httpError(unreachableMessage, 502, "CRAWLY_UNREACHABLE"), { upstreamStatus: null, networkError: err.cause?.code || err.message });
  } finally {
    clearTimeout(timer);
  }

  // Read as text first so a non-JSON body (HTML error page, plain-text
  // crash message) can be logged safely instead of silently discarded.
  let rawText = "";
  try {
    rawText = await response.text();
  } catch {
    rawText = "";
  }
  let payload = null;
  try {
    payload = rawText ? JSON.parse(rawText) : null;
  } catch {
    payload = null;
  }

  const diagnostics = {
    domain,
    httpStatus: response.status,
    shape: payload == null ? "invalid-json" : describeShape(payload),
  };
  const bodyInfo = payload == null
    ? { contentType: response.headers.get("content-type") || null, bodySnippet: safeBodySnippet(rawText, apiKey) }
    : {};
  diagnostics.elapsedMs = Date.now() - startedAt;
  const upstream = {
    upstreamStatus: response.status,
    upstreamBody: payload == null
      ? bodyInfo.bodySnippet
      : safeBodySnippet(JSON.stringify(payload), apiKey),
  };

  if (!response.ok) {
    console.warn("[crawly] error response", JSON.stringify({ ...diagnostics, ...bodyInfo, ...logContext }));
    const detail = safeUpstreamMessage(payload, apiKey);
    if (response.status === 401 || response.status === 403) {
      throw fail(httpError("Crawly authentication failed. Check the server Crawly API key.", 502, "CRAWLY_AUTH_FAILED"), upstream);
    }
    if (response.status === 429) {
      throw fail(httpError("Crawly daily rate limit reached. Please try again later.", 429, "CRAWLY_RATE_LIMITED"), upstream);
    }
    if (response.status === 400) {
      throw fail(httpError(
        detail ? `Crawly rejected the request: ${detail}` : "Crawly rejected the request (400).",
        502,
        "CRAWLY_BAD_REQUEST"
      ), upstream);
    }
    throw fail(httpError(
      detail
        ? `Crawly service error: ${detail}`
        : `Crawly's server returned an internal error (HTTP ${response.status}) for ${domain}. This is a problem on Crawly's side, not in your project data — please try again later.`,
      502,
      "CRAWLY_SERVER_ERROR"
    ), upstream);
  }

  if (payload == null) {
    console.warn("[crawly] invalid json", JSON.stringify({ ...diagnostics, ...bodyInfo, ...logContext }));
    throw fail(httpError("Crawly returned an empty or invalid response.", 502, "CRAWLY_UNEXPECTED_RESPONSE"), upstream);
  }
  if (isPlainObject(payload) && (payload.error || payload.success === false)) {
    console.warn("[crawly] error payload", JSON.stringify({ ...diagnostics, bodySnippet: upstream.upstreamBody, ...logContext }));
    const detail = safeUpstreamMessage(payload, apiKey);
    throw fail(httpError(detail ? `Crawly error: ${detail}` : "Crawly reported an error.", 502, "CRAWLY_SERVER_ERROR"), upstream);
  }

  return { payload, diagnostics };
}

// Safe log, never API key
function logRawResponsePage(domain, page, payload, parsed) {
  const backlinksBlock = isPlainObject(payload.backlinks) ? payload.backlinks : null;
  const rawItems = backlinksBlock && Array.isArray(backlinksBlock.backlinks) ? backlinksBlock.backlinks : [];
  console.log("[crawly] raw response", JSON.stringify({
    domain,
    page,
    topLevelKeys: isPlainObject(payload) ? Object.keys(payload) : [],
    backlinksObjectKeys: backlinksBlock ? Object.keys(backlinksBlock) : [],
    summaryReferringDomains: parsed.totalReferringDomains,
    summaryTotalLinks: parsed.totalBacklinks,
    backlinksBlockTotal: parsed.listedReferringDomains,
    rawRecordsInThisPage: parsed.rawRecordCount,
    parsedRowsInThisPage: parsed.rows.length,
    invalidRecords: parsed.invalidRecords,
    mergedDuplicates: parsed.mergedDuplicates,
    firstFiveRawRecords: rawItems.slice(0, 5),
  }));
}

async function fetchCrawlyBacklinks(domain) {
  const apiKey = getCrawlyApiKey();
  if (!apiKey) {
    throw httpError("Backlinks are not configured: set CRAWLY_API_KEY on the server.", 500, "CRAWLY_NOT_CONFIGURED");
  }

  const startedAt = Date.now();
  const byDomain = new Map();
  const rows = [];

  let page = 0;
  let pageParams = null;
  let firstPayload = null;
  let firstDiagnostics = null;
  let firstParsed = null;
  let listedTotal = null;
  let pagesFetched = 0;
  let rawRecordCount = 0;
  let stoppedReason = "complete";

  while (true) {
    page += 1;
    let payload;
    let diagnostics;
    try {
      const fetched = await fetchCrawlyPage(domain, apiKey, pageParams);
      payload = fetched.payload;
      diagnostics = fetched.diagnostics;
    } catch (err) {
      if (page === 1) throw err;
      console.warn("[crawly] pagination stopped: fetch failed on page", page, err.code || "", err.message);
      stoppedReason = "fetch_error";
      break;
    }

    let parsedPage;
    try {
      parsedPage = parseCrawlyPayload(payload);
    } catch (err) {
      if (page === 1) throw err;
      console.warn("[crawly] pagination stopped: unexpected shape on page", page);
      stoppedReason = "unexpected_shape";
      break;
    }

    logRawResponsePage(domain, page, payload, parsedPage);

    if (page === 1) {
      firstPayload = payload;
      firstDiagnostics = diagnostics;
      firstParsed = parsedPage;
      listedTotal = parsedPage.listedReferringDomains;
    }

    rawRecordCount += parsedPage.rawRecordCount;
    let newThisPage = 0;
    for (const row of parsedPage.rows) {
      if (!mergeRowInto(byDomain, rows, row)) newThisPage += 1;
    }
    pagesFetched = page;

    const supportsPaging = parsedPage.listOffset != null && parsedPage.listLimit != null;

    if (!supportsPaging) {
      stoppedReason = "no_pagination_support";
      break;
    }
    if (parsedPage.rows.length === 0) {
      stoppedReason = "empty_page";
      break;
    }
    if (page > 1 && newThisPage === 0) {
      stoppedReason = "no_new_data";
      break;
    }
    if (listedTotal != null && rows.length >= listedTotal) {
      stoppedReason = "complete";
      break;
    }
    if (parsedPage.rawRecordCount < parsedPage.listLimit) {
      stoppedReason = "short_page";
      break;
    }
    if (page >= CRAWLY_MAX_PAGES) {
      stoppedReason = "max_pages_reached";
      break;
    }
    if (Date.now() - startedAt >= CRAWLY_MAX_TOTAL_MS) {
      stoppedReason = "time_budget_reached";
      break;
    }

    pageParams = { limit: parsedPage.listLimit, offset: parsedPage.listOffset + parsedPage.listLimit };
  }

  const sumLinkCounts = rows.reduce((sum, r) => sum + (r.linkCount ?? 0), 0);

  // Provider vs retrieved counts
  console.log("[crawly] count check", JSON.stringify({
    domain,
    crawlySummaryReferringDomains: firstParsed.totalReferringDomains,
    crawlySummaryTotalLinks: firstParsed.totalBacklinks,
    crawlyBacklinksTotal: listedTotal,
    crawlyRawRecords: rawRecordCount,
    parsedDomainRows: rows.length,
    sumOfLinkCounts: sumLinkCounts,
    pagesFetched,
    stoppedReason,
  }));

  return {
    rows,
    rawRecordCount,
    sumLinkCounts,
    totalBacklinks: firstParsed.totalBacklinks,
    totalReferringDomains: firstParsed.totalReferringDomains,
    authorityScore: firstParsed.authorityScore,
    listedReferringDomains: listedTotal,
    listLimit: firstParsed.listLimit,
    listOffset: firstParsed.listOffset,
    harmonicRank: firstParsed.harmonicRank,
    pageRankRank: firstParsed.pageRankRank,
    hostCount: firstParsed.hostCount,
    raw: firstPayload,
    diagnostics: { ...firstDiagnostics, pagesFetched, stoppedReason },
  };
}

module.exports = {
  normalizeDomain,
  fetchCrawlyBacklinks,
  parseCrawlyPayload,
  describeShape,
  CRAWLY_BACKLINKS_ENDPOINT,
  // shared with crawlyAuthority.js (same Crawly integration + API key)
  fetchCrawlyJson,
  getCrawlyApiKey,
  httpError,
  isPlainObject,
  toInt,
  toFloat,
  firstDefined,
};