const { normalizeUrl, siteKey, fetchPage } = require("./seoContentCrawler");

const PROBE_TIMEOUT_MS = 10000;
const PROBE_CONCURRENCY = 4;

const CANONICAL_STATES = [
  "missing",
  "self",
  "self_normalized",
  "other",
  "redirect",
  "error",
  "blocked",
  "noindex",
  "offsite",
  "invalid",
  "conflicting",
  "unverified",
];

const CANONICAL_STATE_LABELS = {
  missing: "Missing canonical",
  self: "Valid self-canonical",
  self_normalized: "Self-canonical with normalization differences",
  other: "Canonical points to another URL",
  redirect: "Canonical points to a redirect",
  error: "Canonical points to a 4xx/5xx URL",
  blocked: "Canonical target blocked by robots.txt",
  noindex: "Canonical target has noindex",
  offsite: "Canonical points to another domain",
  invalid: "Malformed canonical",
  conflicting: "Conflicting canonical tags",
  unverified: "Canonical target not checked",
};

function trimmed(value) {
  return String(value == null ? "" : value).trim();
}

// Absolute http(s) URL or null
function absoluteCanonical(value) {
  const raw = trimmed(value);
  if (!raw) return null;
  let u;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol)) return null;
  if (u.username || u.password) return null;
  return u;
}

function isRelativeValue(raw) {
  const value = trimmed(raw);
  if (!value) return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return false;
  return !value.startsWith("//");
}

function malformedReason(raw, resolvedAbsolute) {
  const value = trimmed(raw);
  if (!value) return "The canonical tag has an empty href";
  if (/\s/.test(value)) return "The canonical value contains whitespace";
  if (/^(javascript|data|mailto|tel):/i.test(value)) return "The canonical value uses an unsupported scheme";
  if (!resolvedAbsolute) return `"${value.slice(0, 200)}" is not a valid absolute http(s) URL`;
  return null;
}

// Differences that survive normalization
function normalizationDifferences(canonicalObj, pageUrl) {
  const diffs = [];
  let page;
  try {
    page = new URL(pageUrl);
  } catch {
    return diffs;
  }
  if (canonicalObj.protocol !== page.protocol) diffs.push(`protocol ${canonicalObj.protocol.replace(":", "")} vs ${page.protocol.replace(":", "")}`);
  if (canonicalObj.hostname.toLowerCase() !== page.hostname.toLowerCase()) diffs.push(`host ${canonicalObj.hostname} vs ${page.hostname}`);
  const cPath = canonicalObj.pathname || "/";
  const pPath = page.pathname || "/";
  if (cPath !== pPath) {
    if (cPath.replace(/\/+$/, "") === pPath.replace(/\/+$/, "")) diffs.push("trailing slash");
    else if (cPath.toLowerCase() === pPath.toLowerCase()) diffs.push("path letter case");
    else diffs.push(`path ${cPath} vs ${pPath}`);
  }
  if (canonicalObj.search !== page.search) diffs.push("query string");
  return diffs;
}

function describeTarget(state) {
  return CANONICAL_STATE_LABELS[state] || state;
}

// Classify one page's canonical tags
function auditCanonical(context) {
  const {
    record,
    toKey,
    site,
    lookupTarget,
    targetCanonicalOf,
  } = context;

  const issues = [];
  const rawValues = Array.isArray(record.canonicalRaw) && record.canonicalRaw.length
    ? record.canonicalRaw
    : (record.canonicalUrls || []);
  const resolvedValues = record.canonicalUrls || [];

  if (!resolvedValues.length) {
    issues.push({
      code: "CANONICAL_MISSING",
      description: "No rel=\"canonical\" link was found in the HTML.",
      recommendation: "Add a self-referencing canonical link to this page.",
    });
    return { status: "missing", target: null, targetState: null, issues };
  }

  const distinctResolved = [...new Set(resolvedValues.map((v) => trimmed(v)).filter(Boolean))];
  if (resolvedValues.length > distinctResolved.length) {
    issues.push({
      code: "CANONICAL_DUPLICATE",
      description: `The same canonical URL is declared ${resolvedValues.length} times.`,
      recommendation: "Keep exactly one rel=\"canonical\" tag in the page head.",
      data: { tags: resolvedValues.length },
    });
  }
  const conflicting = distinctResolved.length > 1;
  if (conflicting) {
    issues.push({
      code: "CANONICAL_MULTIPLE",
      description: `${distinctResolved.length} different canonical URLs are declared: ${distinctResolved.slice(0, 3).join(", ")}.`,
      recommendation: "Keep a single canonical URL; search engines may ignore all of them.",
      data: { canonicals: distinctResolved.slice(0, 10) },
    });
  }

  const firstResolved = distinctResolved[0] || "";
  const firstRaw = trimmed(rawValues[0]) || firstResolved;
  const canonicalObj = absoluteCanonical(firstResolved);
  const reason = malformedReason(firstRaw, canonicalObj);
  if (!canonicalObj) {
    issues.push({
      code: "CANONICAL_INVALID",
      description: `${reason}.`,
      recommendation: "Use a full absolute http(s) URL in the canonical tag.",
      data: { value: firstRaw.slice(0, 300) },
    });
    return { status: "invalid", target: null, targetState: null, issues };
  }
  if (reason) {
    issues.push({
      code: "CANONICAL_INVALID",
      description: `${reason}.`,
      recommendation: "Clean up the canonical value so it is a single absolute URL.",
      data: { value: firstRaw.slice(0, 300) },
    });
  }
  if (isRelativeValue(firstRaw)) {
    issues.push({
      code: "CANONICAL_RELATIVE",
      description: `The canonical is declared as a relative path ("${firstRaw.slice(0, 120)}") and resolves to ${canonicalObj.toString()}.`,
      recommendation: "Declare canonicals as absolute URLs to avoid base-URL mistakes.",
    });
  }

  const target = toKey(canonicalObj) || normalizeUrl(canonicalObj.toString());
  const selfKeys = new Set([record.url, toKey(record.finalUrl || record.url)].filter(Boolean));
  const offSite = siteKey(canonicalObj.hostname) !== site;

  if (target && selfKeys.has(target)) {
    const diffs = normalizationDifferences(canonicalObj, record.finalUrl || record.url);
    if (diffs.length) {
      issues.push({
        code: "CANONICAL_NORMALIZATION",
        description: `The canonical ${canonicalObj.toString()} differs from the crawled URL by ${diffs.join(", ")}.`,
        recommendation: "Use exactly the same URL form in the canonical tag as the URL you link and serve.",
        data: { differences: diffs },
      });
      return { status: conflicting ? "conflicting" : "self_normalized", target, targetState: "self", issues };
    }
    return { status: conflicting ? "conflicting" : "self", target, targetState: "self", issues };
  }

  if (offSite) {
    issues.push({
      code: "CANONICAL_OFFSITE",
      description: `The canonical points to ${canonicalObj.toString()} on another domain.`,
      recommendation: "Confirm this cross-domain canonical is intended; otherwise point it at this site.",
    });
    return { status: conflicting ? "conflicting" : "offsite", target, targetState: "offsite", issues };
  }

  const info = target ? lookupTarget(target) : null;
  let status = "other";
  let targetState = "unknown";

  if (!info) {
    targetState = "unverified";
    issues.push({
      code: "CANONICAL_UNVERIFIED",
      description: `The canonical points to ${target || canonicalObj.toString()}, which was not reached in this crawl, so its status is unknown.`,
      recommendation: "Check that the canonical target is reachable and returns HTTP 200.",
    });
    status = "unverified";
  } else if (info.type === "redirect") {
    targetState = "redirect";
    status = "redirect";
    issues.push({
      code: "CANONICAL_TO_REDIRECT",
      description: `The canonical points to ${target}, which redirects${info.finalUrl ? ` to ${info.finalUrl}` : ""}.`,
      recommendation: "Point the canonical directly at the final destination URL.",
      data: { target, finalUrl: info.finalUrl || null },
    });
  } else if (info.type === "client_error" || info.type === "server_error" || info.type === "failed") {
    targetState = info.type;
    status = "error";
    issues.push({
      code: "CANONICAL_TO_ERROR",
      description: `The canonical points to ${target}, which returns ${info.httpStatus != null ? `HTTP ${info.httpStatus}` : "no response"}.`,
      recommendation: "Point the canonical at a live page that returns HTTP 200.",
      data: { target, httpStatus: info.httpStatus ?? null },
    });
  } else if (info.type === "blocked") {
    targetState = "blocked";
    status = "blocked";
    issues.push({
      code: "CANONICAL_TARGET_PROBLEM",
      description: `The canonical points to ${target}, which robots.txt blocks from crawling.`,
      recommendation: "Point the canonical at a crawlable page or allow the target in robots.txt.",
      data: { target },
    });
  } else if (info.noindex) {
    targetState = "noindex";
    status = "noindex";
    issues.push({
      code: "CANONICAL_TARGET_PROBLEM",
      description: `The canonical points to ${target}, which is marked noindex.`,
      recommendation: "Point the canonical at an indexable page.",
      data: { target },
    });
  } else {
    targetState = "page";
    status = "other";
    issues.push({
      code: "CANONICALIZED",
      description: `The canonical points to ${target}, which returns HTTP ${info.httpStatus ?? 200}. This is only a problem if this page should be indexed on its own.`,
      recommendation: "Confirm the canonical target is the preferred version of this page.",
      data: { target },
    });
    const next = targetCanonicalOf ? targetCanonicalOf(target) : null;
    if (next && next !== target && !selfKeys.has(next)) {
      issues.push({
        code: "CANONICAL_CHAIN",
        description: `The canonical target ${target} itself canonicalises to ${next}.`,
        recommendation: "Point this page's canonical straight at the final canonical URL.",
        data: { target, next },
      });
    }
  }

  return { status: conflicting ? "conflicting" : status, target, targetState, issues };
}

// Check canonical targets missing from crawl
async function probeCanonicalTargets(targets, { guard, limit = 50 }) {
  const results = new Map();
  const queue = [...new Set(targets)].slice(0, limit);
  let index = 0;
  const workers = Array.from({ length: Math.min(PROBE_CONCURRENCY, queue.length || 1) }, async () => {
    for (;;) {
      const i = index;
      index += 1;
      if (i >= queue.length) return;
      const url = queue[i];
      let res;
      try {
        res = await fetchPage(url, {
          guard,
          timeoutMs: PROBE_TIMEOUT_MS,
          maxBytes: 256 * 1024,
          accept: "text/html,application/xhtml+xml",
        });
      } catch (err) {
        results.set(url, { httpStatus: null, finalStatus: null, finalUrl: null, isRedirect: false, noindex: false, error: err.message });
        continue;
      }
      const chain = res.redirectChain || [];
      const finalKey = res.finalUrl ? normalizeUrl(res.finalUrl) : null;
      const xRobots = String(res.xRobotsTag || "").toLowerCase();
      const metaNoindex = /<meta[^>]+name\s*=\s*["']?robots["']?[^>]*content\s*=\s*["'][^"']*noindex/i.test(res.html || "");
      results.set(url, {
        httpStatus: chain.length ? chain[0].status : res.status ?? null,
        finalStatus: res.status ?? null,
        finalUrl: finalKey || res.finalUrl || null,
        isRedirect: Boolean(chain.length && finalKey !== url),
        noindex: metaNoindex || xRobots.includes("noindex"),
        error: res.error || null,
      });
    }
  });
  await Promise.all(workers);
  return results;
}

module.exports = {
  CANONICAL_STATES,
  CANONICAL_STATE_LABELS,
  absoluteCanonical,
  auditCanonical,
  describeTarget,
  isRelativeValue,
  malformedReason,
  normalizationDifferences,
  probeCanonicalTargets,
};