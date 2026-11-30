const { normalizeUrl, sameSiteNormalizer, siteKey, CRAWL_LIMITS } = require("./seoContentCrawler");
const { auditCanonical, CANONICAL_STATES, CANONICAL_STATE_LABELS } = require("./seoCanonicalAudit");

const SEVERITY_RANK = { critical: 3, warning: 2, notice: 1 };

const TECH_THRESHOLDS = {
  redirectChainHops: 2,
  maxClickDepth: 3,
  maxPathSegments: 5,
  maxUrlLength: 115,
  maxQueryParams: 3,
};

const TECH_ISSUES = {
  BROKEN_URL: { category: "Status Codes", severity: "critical", title: "Broken URL (4xx)" },
  SERVER_ERROR: { category: "Status Codes", severity: "critical", title: "Server error (5xx)" },
  UNEXPECTED_STATUS: { category: "Status Codes", severity: "warning", title: "Non-200 success status" },
  NOT_HTML_RESPONSE: { category: "Crawlability", severity: "notice", title: "URL no longer returns HTML" },
  CRAWL_FAILED: { category: "Crawlability", severity: "critical", title: "URL could not be crawled" },
  PAGE_TOO_LARGE: { category: "Crawlability", severity: "warning", title: "Page larger than crawl limit" },
  BLOCKED_BY_ROBOTS: { category: "Crawlability", severity: "notice", title: "Blocked by robots.txt" },
  LINKS_TO_BROKEN_URLS: { category: "Crawlability", severity: "warning", title: "Internal links to broken URLs" },
  REDIRECT: { category: "Redirects", severity: "notice", title: "Internal URL redirects" },
  TEMPORARY_REDIRECT: { category: "Redirects", severity: "notice", title: "Temporary redirect (302/307)" },
  REDIRECT_CHAIN: { category: "Redirects", severity: "warning", title: "Redirect chain" },
  REDIRECT_LOOP: { category: "Redirects", severity: "critical", title: "Redirect loop" },
  TOO_MANY_REDIRECTS: { category: "Redirects", severity: "critical", title: "Too many redirects" },
  REDIRECT_TO_ERROR: { category: "Redirects", severity: "critical", title: "Redirect ends in error" },
  REDIRECT_OFFSITE: { category: "Redirects", severity: "notice", title: "Redirects to another domain" },
  LINKS_TO_REDIRECTS: { category: "Redirects", severity: "notice", title: "Internal links to redirects" },
  NOINDEX: { category: "Indexability", severity: "warning", title: "Page has noindex" },
  NOFOLLOW: { category: "Indexability", severity: "notice", title: "Page has nofollow" },
  CANONICAL_MISSING: { category: "Canonicals", severity: "notice", title: "Missing canonical" },
  CANONICAL_MULTIPLE: { category: "Canonicals", severity: "warning", title: "Conflicting canonical tags" },
  CANONICAL_DUPLICATE: { category: "Canonicals", severity: "notice", title: "Duplicate canonical tags" },
  CANONICAL_INVALID: { category: "Canonicals", severity: "warning", title: "Malformed canonical URL" },
  CANONICAL_RELATIVE: { category: "Canonicals", severity: "notice", title: "Relative canonical URL" },
  CANONICAL_NORMALIZATION: { category: "Canonicals", severity: "notice", title: "Canonical normalization mismatch" },
  CANONICALIZED: { category: "Canonicals", severity: "notice", title: "Canonical points to another URL" },
  CANONICAL_TO_REDIRECT: { category: "Canonicals", severity: "warning", title: "Canonical points to a redirect" },
  CANONICAL_TO_ERROR: { category: "Canonicals", severity: "critical", title: "Canonical points to a 4xx/5xx URL" },
  CANONICAL_CHAIN: { category: "Canonicals", severity: "warning", title: "Canonical chain" },
  CANONICAL_OFFSITE: { category: "Canonicals", severity: "notice", title: "Canonical points to another domain" },
  CANONICAL_UNVERIFIED: { category: "Canonicals", severity: "notice", title: "Canonical target not verified" },
  CANONICAL_TARGET_PROBLEM: { category: "Canonicals", severity: "warning", title: "Canonical target not indexable" },
  TRAILING_SLASH_VARIANTS: { category: "URL Structure", severity: "notice", title: "Trailing slash variants linked" },
  TRACKING_PARAMS_IN_LINKS: { category: "URL Structure", severity: "notice", title: "Tracking parameters in internal links" },
  HOST_VARIANTS_IN_LINKS: { category: "URL Structure", severity: "notice", title: "Protocol/host variants linked" },
  PARAMETER_DUPLICATE: { category: "URL Structure", severity: "notice", title: "Parameter URL duplicates another URL" },
  DEEP_CLICK_DEPTH: { category: "URL Structure", severity: "notice", title: "Deep click depth" },
  DEEP_URL_PATH: { category: "URL Structure", severity: "notice", title: "Deep URL path" },
  URL_UPPERCASE: { category: "URL Structure", severity: "notice", title: "URL contains uppercase letters" },
  URL_UNDERSCORES: { category: "URL Structure", severity: "notice", title: "URL uses underscores" },
  URL_TOO_LONG: { category: "URL Structure", severity: "notice", title: "URL is too long" },
  URL_MANY_PARAMS: { category: "URL Structure", severity: "notice", title: "URL has many parameters" },
  URL_UNSAFE_CHARS: { category: "URL Structure", severity: "notice", title: "URL contains spaces or encoded characters" },
  DOUBLE_SLASH_IN_LINKS: { category: "URL Structure", severity: "notice", title: "Internal links contain double slashes" },
  NO_DIRECT_INLINKS: { category: "Internal Links", severity: "warning", title: "No internal links to page" },
  SINGLE_INLINK: { category: "Internal Links", severity: "notice", title: "Only one internal link to page" },
  NO_INTERNAL_OUTLINKS: { category: "Internal Links", severity: "notice", title: "Page has no internal links" },
};

const CANONICALIZED_STATES = new Set(["other", "redirect", "error", "blocked", "noindex", "offsite", "unverified"]);

const TRACKING_RE = /[?&](utm_[^=&]*|gclid|gclsrc|dclid|fbclid|msclkid|yclid|twclid|ttclid|mc_cid|mc_eid|_ga|_gl|_hsenc|_hsmi|igshid|srsltid|wbraid|gbraid|mkt_tok)=/i;

function makeIssue(code, description, recommendation, data = null) {
  const rule = TECH_ISSUES[code];
  return { code, category: rule.category, severity: rule.severity, title: rule.title, description, recommendation, data };
}

function preview(list, max = 5) {
  const shown = list.slice(0, max).join(", ");
  return list.length > max ? `${shown} and ${list.length - max} more` : shown;
}

function statusClass(status) {
  if (status == null) return "none";
  return `${Math.floor(status / 100)}xx`;
}

function parseDirectives(robotsMetas, xRobotsTag) {
  const found = { noindex: false, nofollow: false, sources: [], directives: [] };
  const apply = (value, source) => {
    for (const part of String(value || "").toLowerCase().split(",")) {
      let token = part.trim();
      if (!token) continue;
      const scoped = /^([a-z0-9_-]+)\s*:\s*(.+)$/.exec(token);
      if (scoped && !/^(unavailable_after|max-snippet|max-image-preview|max-video-preview)$/.test(scoped[1])) {
        if (scoped[1] !== "googlebot") continue;
        token = scoped[2].trim();
      }
      found.directives.push(`${token} (${source})`);
      if (token === "noindex" || token === "none") { found.noindex = true; found.sources.push(`noindex via ${source}`); }
      if (token === "nofollow" || token === "none") { found.nofollow = true; found.sources.push(`nofollow via ${source}`); }
    }
  };
  for (const m of robotsMetas || []) apply(m.content, `meta ${m.name}`);
  if (xRobotsTag) apply(xRobotsTag, "X-Robots-Tag");
  return found;
}

// Derive tech URL type
const REDIRECT_FAILURES = new Set(["REDIRECT_LOOP", "TOO_MANY_REDIRECTS", "BAD_REDIRECT"]);

function urlTypeOf(r) {
  if (r.urlType === "blocked") return "blocked";
  if (r.isRedirect || REDIRECT_FAILURES.has(r.fetchErrorCode)) return "redirect";
  if (r.httpStatus == null) return "failed";
  if (r.httpStatus >= 500) return "server_error";
  if (r.httpStatus >= 400) return "client_error";
  if (r.httpStatus === 200 && r.hasHtml) return "page";
  return "other";
}

function pathSegments(url) {
  try {
    return new URL(url).pathname.split("/").filter(Boolean).length;
  } catch {
    return 0;
  }
}

// Deterministic URL format checks
function urlFormatIssues(url) {
  const out = [];
  let u;
  try { u = new URL(url); } catch { return out; }
  const path = u.pathname;
  const plainPath = path.replace(/%[0-9A-Fa-f]{2}/g, "");
  if (/[A-Z]/.test(plainPath)) {
    out.push(["URL_UPPERCASE", `Path "${path}" contains uppercase letters.`, "Use lowercase URLs and redirect uppercase variants."]);
  }
  if (plainPath.includes("_")) {
    out.push(["URL_UNDERSCORES", `Path "${path}" uses underscores.`, "Use hyphens to separate words in new URLs."]);
  }
  if (url.length > TECH_THRESHOLDS.maxUrlLength) {
    out.push(["URL_TOO_LONG", `URL is ${url.length} characters long (threshold ${TECH_THRESHOLDS.maxUrlLength}).`, "Use shorter, descriptive URLs for new pages."]);
  }
  const params = [...new Set([...u.searchParams.keys()])];
  if (params.length > TECH_THRESHOLDS.maxQueryParams) {
    out.push(["URL_MANY_PARAMS", `URL has ${params.length} query parameters: ${preview(params, 5)}.`, "Avoid linking to URLs with many parameters; use clean URLs."]);
  }
  if (/%20|%[89A-Fa-f][0-9A-Fa-f]/.test(path)) {
    out.push(["URL_UNSAFE_CHARS", `Path "${path}" contains encoded spaces or non-ASCII characters.`, "Prefer plain ASCII, hyphen-separated URL paths."]);
  }
  return out;
}

function stripQuery(url) {
  try {
    const u = new URL(url);
    u.search = "";
    return u.toString();
  } catch {
    return null;
  }
}

// Analyze all stored URL records
function analyzeTechnical(records, { websiteUrl, primaryUrl, probes = new Map() }) {
  const siteObj = new URL(normalizeUrl(websiteUrl) || websiteUrl);
  const site = siteKey(siteObj.hostname);
  let primary;
  try { primary = new URL(primaryUrl || siteObj.toString()); } catch { primary = siteObj; }
  const toKey = sameSiteNormalizer(site, primary);
  const entryUrls = new Set([toKey(primary), normalizeUrl(websiteUrl)].filter(Boolean));

  const byUrl = new Map(records.map((r) => [r.url, r]));
  const types = new Map(records.map((r) => [r.url, urlTypeOf(r)]));

  const inlinks = new Map();
  const forms = new Map();
  for (const r of records) {
    for (const target of r.internalLinks || []) {
      if (target === r.url) continue;
      if (!inlinks.has(target)) inlinks.set(target, new Set());
      inlinks.get(target).add(r.url);
    }
    for (const raw of r.rawInternalLinks || []) {
      const key = toKey(raw);
      if (!key) continue;
      if (!forms.has(key)) forms.set(key, new Set());
      forms.get(key).add(raw);
    }
  }

  const isOffSite = (rec) => {
    try {
      return siteKey(new URL(rec.finalUrl).hostname) !== site;
    } catch {
      return false;
    }
  };

  const redirectBroken = (rec) => {
    if (REDIRECT_FAILURES.has(rec.fetchErrorCode)) return true;
    if (rec.finalStatus != null) return rec.finalStatus >= 400;
    return Boolean(rec.fetchError) && !isOffSite(rec);
  };

  const isBrokenTarget = (url) => {
    const t = types.get(url);
    const rec = byUrl.get(url);
    if (t === "client_error" || t === "server_error" || t === "failed") return true;
    return Boolean(t === "redirect" && rec && redirectBroken(rec));
  };

  const directivesCache = new Map();
  const directivesFor = (rec) => {
    if (!directivesCache.has(rec.url)) directivesCache.set(rec.url, parseDirectives(rec.robotsMetas, rec.xRobotsTag));
    return directivesCache.get(rec.url);
  };

  const lookupTarget = (target) => {
    const rec = byUrl.get(target);
    if (rec) {
      const type = types.get(target);
      return {
        type,
        httpStatus: rec.httpStatus ?? null,
        finalUrl: rec.finalUrl || null,
        noindex: type === "page" ? directivesFor(rec).noindex : false,
        source: "crawl",
      };
    }
    const probe = probes.get(target);
    if (!probe) return null;
    let type = "page";
    if (probe.httpStatus == null) type = "failed";
    else if (probe.isRedirect) type = "redirect";
    else if (probe.httpStatus >= 500) type = "server_error";
    else if (probe.httpStatus >= 400) type = "client_error";
    return {
      type,
      httpStatus: probe.httpStatus ?? null,
      finalUrl: probe.finalUrl || null,
      noindex: Boolean(probe.noindex),
      source: "probe",
    };
  };

  const targetCanonicalOf = (target) => {
    const rec = byUrl.get(target);
    if (!rec || !(rec.canonicalUrls || []).length) return null;
    try {
      const u = new URL(rec.canonicalUrls[0]);
      if (!/^https?:$/.test(u.protocol)) return null;
      return toKey(u);
    } catch {
      return null;
    }
  };

  const pagesByUrlNoQuery = new Map();
  for (const r of records) {
    if (types.get(r.url) !== "page") continue;
    try {
      if (!new URL(r.url).search) pagesByUrlNoQuery.set(r.url, r);
    } catch { }
  }

  const derived = new Map();

  for (const r of records) {
    const type = types.get(r.url);
    const issues = [];
    const sources = [...(inlinks.get(r.url) || [])];
    const linkedFrom = sources.length ? ` Linked from ${sources.length} page(s): ${preview(sources, 3)}.` : "";
    const chain = Array.isArray(r.redirectChain) ? r.redirectChain : [];
    let crawlability = "crawlable";
    let indexability = "unknown";
    const indexReasons = [];
    let canonicalStatus = null;
    let canonicalTarget = null;
    let canonicalTargetState = null;
    let directives = { noindex: false, nofollow: false, sources: [], directives: [] };

    if (type === "blocked") {
      crawlability = "blocked";
      indexReasons.push("Blocked by robots.txt, so page directives could not be read");
      issues.push(makeIssue("BLOCKED_BY_ROBOTS", `robots.txt disallows crawling this URL.${linkedFrom}`, "Confirm this URL should be blocked; remove internal links if it should not be reached."));
    } else if (type === "failed") {
      crawlability = "failed";
      indexReasons.push("URL could not be fetched");
      issues.push(makeIssue("CRAWL_FAILED", `${r.fetchError || "No response"}.${linkedFrom}`, "Check that the URL is reachable and responds quickly."));
    } else if (type === "redirect") {
      crawlability = "redirect";
      indexability = "not_indexable";
      indexReasons.push(`Redirects to ${r.finalUrl}`);
      const hops = chain.length;
      const first = chain[0];
      if (r.fetchErrorCode === "REDIRECT_LOOP") {
        issues.push(makeIssue("REDIRECT_LOOP", `Redirect loop: ${chain.map((c) => c.from).join(" → ")}.${linkedFrom}`, "Fix the redirect rules so the URL resolves to one final page."));
      } else if (r.fetchErrorCode === "TOO_MANY_REDIRECTS") {
        issues.push(makeIssue("TOO_MANY_REDIRECTS", `More than ${CRAWL_LIMITS.maxRedirects} redirects were followed.${linkedFrom}`, "Redirect directly to the final URL."));
      } else if (r.fetchErrorCode === "BAD_REDIRECT") {
        issues.push(makeIssue("REDIRECT_TO_ERROR", `Redirect has an invalid Location header.${linkedFrom}`, "Fix the redirect target URL."));
      } else if (r.finalStatus != null && r.finalStatus >= 400) {
        issues.push(makeIssue("REDIRECT_TO_ERROR", `Redirects to ${r.finalUrl}, which returns HTTP ${r.finalStatus}.${linkedFrom}`, "Point the redirect to a working page or remove links to this URL."));
      } else if (r.finalStatus == null && r.fetchError && !isOffSite(r)) {
        issues.push(makeIssue("REDIRECT_TO_ERROR", `Redirect target could not be fetched: ${r.fetchError}.${linkedFrom}`, "Point the redirect to a working page."));
      } else if (isOffSite(r)) {
        issues.push(makeIssue("REDIRECT_OFFSITE", `Redirects to ${r.finalUrl}.${linkedFrom}`, "Confirm the external redirect is intended; link to the destination directly."));
      } else {
        issues.push(makeIssue("REDIRECT", `HTTP ${first?.status ?? r.httpStatus} redirect to ${r.finalUrl}.${linkedFrom}`, "Update internal links to point directly to the final URL."));
      }
      if (hops >= TECH_THRESHOLDS.redirectChainHops && !REDIRECT_FAILURES.has(r.fetchErrorCode)) {
        issues.push(makeIssue("REDIRECT_CHAIN", `${hops} redirect hops: ${[...chain.map((c) => c.from), chain[hops - 1].to].join(" → ")}.`, "Redirect the source URL straight to the final destination.", { hops }));
      }
      if (chain.some((c) => c.status === 302 || c.status === 307)) {
        issues.push(makeIssue("TEMPORARY_REDIRECT", `Uses a temporary redirect (${chain.filter((c) => c.status === 302 || c.status === 307).map((c) => c.status).join(", ")}).`, "Use a 301/308 redirect if the move is permanent."));
      }
    } else if (type === "client_error") {
      crawlability = "error";
      indexability = "not_indexable";
      indexReasons.push(`Returns HTTP ${r.httpStatus}`);
      issues.push(makeIssue("BROKEN_URL", `Returns HTTP ${r.httpStatus}.${linkedFrom}`, "Restore the page, redirect it to a relevant page, or remove links to it.", { inlinks: sources.length }));
    } else if (type === "server_error") {
      crawlability = "error";
      indexability = "not_indexable";
      indexReasons.push(`Returns HTTP ${r.httpStatus}`);
      issues.push(makeIssue("SERVER_ERROR", `Returns HTTP ${r.httpStatus}.${linkedFrom}`, "Check the server logs and fix the error.", { inlinks: sources.length }));
    } else if (type === "other") {
      crawlability = "error";
      indexability = "not_indexable";
      if (r.pageTooLarge) {
        indexReasons.push("HTML could not be read within the size limit");
        indexability = "unknown";
        issues.push(makeIssue("PAGE_TOO_LARGE", `The page is larger than the crawler's size limit.${linkedFrom}`, "Reduce the HTML size of this page."));
      } else if (r.httpStatus === 200) {
        indexReasons.push("Response is not an HTML page");
        issues.push(makeIssue("NOT_HTML_RESPONSE", `${r.fetchError || "Response is not HTML"}.${linkedFrom}`, "Confirm this URL should serve a file instead of a page."));
      } else {
        indexReasons.push(`Returns HTTP ${r.httpStatus}, not 200`);
        issues.push(makeIssue("UNEXPECTED_STATUS", `Returns HTTP ${r.httpStatus} instead of 200.${linkedFrom}`, "Serve the page with HTTP 200 if it should be indexed."));
      }
    } else {
      directives = parseDirectives(r.robotsMetas, r.xRobotsTag);
      if (directives.noindex) {
        indexReasons.push(...directives.sources.filter((x) => x.startsWith("noindex")));
        issues.push(makeIssue("NOINDEX", `${directives.sources.filter((x) => x.startsWith("noindex")).join("; ")}.`, "Remove noindex if this page should appear in search results."));
      }
      if (directives.nofollow) {
        issues.push(makeIssue("NOFOLLOW", `${directives.sources.filter((x) => x.startsWith("nofollow")).join("; ")}.`, "Remove nofollow if search engines should follow links on this page."));
      }

      const canonicalResult = auditCanonical({
        record: r,
        toKey,
        site,
        lookupTarget,
        targetCanonicalOf,
      });
      canonicalStatus = canonicalResult.status;
      canonicalTarget = canonicalResult.target;
      canonicalTargetState = canonicalResult.targetState;
      for (const c of canonicalResult.issues) {
        issues.push(makeIssue(c.code, c.description, c.recommendation, c.data ?? null));
      }
      if (CANONICALIZED_STATES.has(canonicalStatus) && canonicalTarget) {
        indexReasons.push(`Canonical points to ${canonicalTarget}`);
      }
      indexability = directives.noindex || CANONICALIZED_STATES.has(canonicalStatus) ? "not_indexable" : "indexable";

      const linked = (r.internalLinks || []).filter((t) => t !== r.url);
      const brokenTargets = linked.filter(isBrokenTarget);
      if (brokenTargets.length) {
        issues.push(makeIssue("LINKS_TO_BROKEN_URLS", `${brokenTargets.length} internal link(s) lead to errors: ${preview(brokenTargets)}.`, "Fix or remove these internal links.", { urls: brokenTargets.slice(0, 50) }));
      }
      const redirectTargets = linked.filter((t) => types.get(t) === "redirect" && !isBrokenTarget(t));
      if (redirectTargets.length) {
        issues.push(makeIssue("LINKS_TO_REDIRECTS", `${redirectTargets.length} internal link(s) point to redirecting URLs: ${preview(redirectTargets)}.`, "Link directly to the final URLs.", { urls: redirectTargets.slice(0, 50) }));
      }

      const noQuery = stripQuery(r.url);
      if (noQuery && noQuery !== r.url && r.contentHash) {
        const base = pagesByUrlNoQuery.get(noQuery);
        if (base && base.contentHash === r.contentHash) {
          issues.push(makeIssue("PARAMETER_DUPLICATE", `Same main content as ${noQuery}.`, "Link to the parameter-free URL or add a canonical to it."));
        }
      }
      if (r.depth != null && r.depth > TECH_THRESHOLDS.maxClickDepth) {
        issues.push(makeIssue("DEEP_CLICK_DEPTH", `Reached ${r.depth} clicks from the start URL (threshold ${TECH_THRESHOLDS.maxClickDepth}).`, "Link to this page from higher-level pages."));
      }

      const isEntry = entryUrls.has(r.url) || r.depth === 0;
      if (!isEntry && sources.length === 0) {
        issues.push(makeIssue("NO_DIRECT_INLINKS", "No crawled page links directly to this URL; it was only reached through a redirect or recrawl.", "Add internal links to this page from relevant pages."));
      } else if (!isEntry && sources.length === 1) {
        issues.push(makeIssue("SINGLE_INLINK", `Only linked from ${sources[0]}.`, "Add more internal links from related pages.", { inlinks: 1 }));
      }
      if (!linked.length) {
        issues.push(makeIssue("NO_INTERNAL_OUTLINKS", "This page does not link to any other internal URL.", "Add links to related pages so users and crawlers can continue."));
      }
      for (const [code, description, recommendation] of urlFormatIssues(r.url)) {
        issues.push(makeIssue(code, description, recommendation));
      }
    }

    const segs = pathSegments(r.url);
    if (type !== "blocked" && segs > TECH_THRESHOLDS.maxPathSegments) {
      issues.push(makeIssue("DEEP_URL_PATH", `URL path has ${segs} folders (threshold ${TECH_THRESHOLDS.maxPathSegments}).`, "Consider a flatter URL structure for new pages."));
    }

    const variants = [...(forms.get(r.url) || [])];
    const noFragment = [...new Set(variants.map((v) => v.split("#")[0]))];
    const slashForms = new Set();
    const trackingForms = [];
    const hostForms = [];
    for (const v of noFragment) {
      try {
        const u = new URL(v);
        if (u.pathname !== "/") slashForms.add(u.pathname.endsWith("/") ? "slash" : "noslash");
        if (TRACKING_RE.test(u.search)) trackingForms.push(v);
        if (u.protocol !== primary.protocol || u.host !== primary.host) hostForms.push(v);
      } catch { }
    }
    const fragmentLinks = variants.filter((v) => v.includes("#")).length;
    const doubleSlash = noFragment.filter((v) => {
      try { return new URL(v).pathname.includes("//"); } catch { return false; }
    });
    if (doubleSlash.length) {
      issues.push(makeIssue("DOUBLE_SLASH_IN_LINKS", `Internal links use double slashes: ${preview(doubleSlash, 3)}.`, "Fix internal links to use a single slash between folders."));
    }
    if (slashForms.size > 1) {
      issues.push(makeIssue("TRAILING_SLASH_VARIANTS", `Linked both with and without a trailing slash: ${preview(noFragment, 4)}.`, "Use one consistent URL format in internal links."));
    }
    if (trackingForms.length) {
      issues.push(makeIssue("TRACKING_PARAMS_IN_LINKS", `Internal links add tracking parameters: ${preview(trackingForms, 3)}.`, "Remove tracking parameters from internal links."));
    }
    if (hostForms.length) {
      issues.push(makeIssue("HOST_VARIANTS_IN_LINKS", `Internal links use another protocol or host: ${preview(hostForms, 3)}.`, `Link using ${primary.protocol}//${primary.host} consistently.`));
    }

    issues.sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]);
    derived.set(r.url, {
      urlType: type,
      statusClass: statusClass(r.httpStatus),
      crawlability,
      indexability,
      indexabilityReasons: indexReasons,
      robotsDirectives: directives.directives,
      noindex: directives.noindex,
      nofollow: directives.nofollow,
      canonicalStatus,
      canonicalTarget,
      canonicalTargetState,
      redirectHops: chain.length,
      inlinkCount: sources.length,
      inlinkSamples: sources.slice(0, 20),
      urlVariants: noFragment.filter((v) => v !== r.url).slice(0, 20),
      fragmentLinks,
      pathDepth: segs,
      issues,
      issueCodes: [...new Set(issues.map((i) => i.code))],
      issueCount: issues.length,
      topSeverity: issues[0]?.severity || null,
    });
  }
  return derived;
}

module.exports = {
  TECH_ISSUES,
  TECH_THRESHOLDS,
  CANONICAL_STATES,
  CANONICAL_STATE_LABELS,
  CANONICALIZED_STATES,
  analyzeTechnical,
  urlFormatIssues,
  parseDirectives,
  urlTypeOf,
};