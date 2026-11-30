const { CRAWL_LIMITS, crawlWebsite, crawlSinglePage, fetchPage, normalizeUrl, createUrlGuard, siteKey } = require("./seoContentCrawler");
const { TECH_ISSUES, TECH_THRESHOLDS, CANONICAL_STATES, CANONICAL_STATE_LABELS, analyzeTechnical } = require("./seoTechnicalAudit");
const { auditRobots, isAllowedForAgent } = require("./seoRobotsAudit");
const { auditSitemaps, SITEMAP_LIMITS } = require("./seoSitemapAudit");
const { probeCanonicalTargets } = require("./seoCanonicalAudit");

const ACTIVE_STATUSES = ["queued", "running"];
const STALE_CRAWL_MS = 10 * 60 * 1000;
const HEARTBEAT_MS = 30 * 1000;
const PROGRESS_WRITE_MS = 2000;
const MAX_ACTIVE_CRAWLS = Math.max(1, parseInt(process.env.SEO_TECHNICAL_MAX_ACTIVE_CRAWLS, 10) || 2);
const SAVE_CHUNK = 20;
const ISSUE_CHUNK = 500;
const URL_TYPES = ["page", "redirect", "client_error", "server_error", "failed", "blocked", "other"];
const CRAWLABILITY = ["crawlable", "redirect", "error", "failed", "blocked"];
const INDEXABILITY = ["indexable", "not_indexable", "unknown"];
const STATUS_CLASSES = ["2xx", "3xx", "4xx", "5xx", "none"];
const SEVERITIES = ["critical", "warning", "notice"];
const CATEGORIES = [...new Set(Object.values(TECH_ISSUES).map((r) => r.category))];
const SEVERITY_ORDER_SQL = { critical: 0, warning: 1, notice: 2 };
const SITEMAP_URL_STATES = [
  "ok", "duplicate", "invalid", "offsite", "broken", "server_error",
  "redirect", "blocked", "noindex", "failed", "not_crawled", "unchecked",
];
const SITEMAP_STATE_LABELS = {
  ok: "OK",
  duplicate: "Duplicate",
  invalid: "Invalid URL",
  offsite: "Other domain",
  broken: "Broken (4xx)",
  server_error: "Server error (5xx)",
  redirect: "Redirects",
  blocked: "Blocked by robots.txt",
  noindex: "Noindex",
  failed: "No response",
  not_crawled: "Not reached by crawl",
  unchecked: "Not verified",
};
const CANONICAL_PROBE_LIMIT = Math.max(0, parseInt(process.env.SEO_TECHNICAL_CANONICAL_PROBES, 10) || 50);
const SITEMAP_ENTRY_CHUNK = 200;
const LINK_KINDS = {
  no_inlinks: "NO_DIRECT_INLINKS",
  single_inlink: "SINGLE_INLINK",
  no_outlinks: "NO_INTERNAL_OUTLINKS",
};
const HOST_PROBE_TIMEOUT_MS = 10000;
const W3C_DATE_RE = /^\d{4}(-\d{2}(-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?)?)?$/;
const SAFE_ERROR_CODES = new Set([
  "INVALID_WEBSITE_URL", "UNSUPPORTED_PROTOCOL", "CREDENTIALS_IN_URL", "PORT_NOT_ALLOWED",
  "PRIVATE_TARGET", "INVALID_HOST", "DNS_FAILED", "OFF_SITE_REDIRECT", "TIMEOUT",
  "TOO_MANY_REDIRECTS", "REDIRECT_LOOP", "BAD_REDIRECT", "FETCH_FAILED", "INVALID_PAGE_URL",
]);

const activeCrawls = new Map();
const lockedProjects = new Set();

function toInt(value) {
  const n = parseInt(value, 10);
  return Number.isNaN(n) ? null : n;
}

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function sendError(res, err, label) {
  if (err.status) return res.status(err.status).json({ error: err.message, code: err.code || null });
  console.error(`[seo-technical] ${label}:`, err);
  return res.status(500).json({ error: "Server error", code: "SERVER_ERROR" });
}

function mapCrawl(c) {
  if (!c) return null;
  return {
    id: c.id,
    seoProjectId: c.seoProjectId,
    status: c.status,
    startUrl: c.startUrl,
    primaryUrl: c.primaryUrl,
    maxPages: c.maxPages,
    urlsDiscovered: c.urlsDiscovered,
    urlsFetched: c.urlsFetched,
    urlsSaved: c.urlsSaved,
    pagesCrawlable: c.pagesCrawlable,
    pagesIndexable: c.pagesIndexable,
    redirects: c.redirects,
    brokenUrls: c.brokenUrls,
    serverErrors: c.serverErrors,
    failedUrls: c.failedUrls,
    blockedUrls: c.blockedUrls,
    nonHtmlSkipped: c.nonHtmlSkipped,
    issuesFound: c.issuesFound,
    issueSummary: c.issueSummary || null,
    limitReached: c.limitReached,
    errorMessage: c.errorMessage || null,
    startedAt: c.startedAt,
    finishedAt: c.finishedAt,
    updatedAt: c.updatedAt,
  };
}

function mapUrlRow(u) {
  return {
    id: u.id,
    seoProjectId: u.seoProjectId,
    url: u.url,
    urlType: u.urlType,
    statusClass: u.statusClass,
    httpStatus: u.httpStatus,
    finalStatus: u.finalStatus,
    finalUrl: u.finalUrl,
    redirectHops: u.redirectHops,
    crawlability: u.crawlability,
    indexability: u.indexability,
    noindex: u.noindex,
    nofollow: u.nofollow,
    canonicalStatus: u.canonicalStatus,
    canonicalTarget: u.canonicalTarget,
    canonicalTargetState: u.canonicalTargetState,
    depth: u.depth,
    inlinkCount: u.inlinkCount,
    issueCount: u.issueCount,
    topSeverity: u.topSeverity,
    inLatestCrawl: u.inLatestCrawl,
    lastCrawledAt: u.lastCrawledAt,
  };
}

function mapIssue(i, url) {
  return {
    id: i.id,
    seoProjectId: i.seoProjectId,
    urlId: i.urlId,
    url: url?.url ?? null,
    httpStatus: url?.httpStatus ?? null,
    urlType: url?.urlType ?? null,
    code: i.code,
    category: i.category,
    severity: i.severity,
    title: i.title,
    description: i.description,
    recommendation: i.recommendation,
    data: i.data,
  };
}

// Crawler record to stored input
function toInput(p) {
  const x = p.extracted;
  return {
    url: p.url,
    isRedirect: Boolean(p.isRedirect),
    httpStatus: p.httpStatus ?? null,
    finalStatus: p.finalStatus ?? null,
    finalUrl: p.finalUrl || null,
    redirectChain: p.redirectChain || [],
    fetchError: p.fetchError || (p.kind === "error" && p.httpStatus == null ? p.errorReason || null : null),
    fetchErrorCode: p.fetchErrorCode || null,
    contentType: p.contentType || null,
    responseTimeMs: p.responseTimeMs ?? null,
    depth: p.depth ?? null,
    hasHtml: p.kind === "content",
    pageTooLarge: Boolean(p.kind === "error" && p.httpStatus === 200 && !p.isRedirect),
    title: x ? x.title : null,
    xRobotsTag: p.kind === "content" ? p.xRobotsTag || null : null,
    robotsMetas: x ? x.robotsMetas || [] : [],
    canonicalUrls: x ? x.canonicalUrls || [] : [],
    canonicalRaw: x ? x.canonicalRaw || [] : [],
    contentHash: x ? x.contentHash : null,
    internalLinks: x ? x.internalLinks : [],
    rawInternalLinks: x ? x.rawInternalLinks || [] : [],
  };
}

function blockedInput(url) {
  return {
    url,
    urlType: "blocked",
    isRedirect: false,
    httpStatus: null,
    finalStatus: null,
    finalUrl: null,
    redirectChain: [],
    fetchError: null,
    fetchErrorCode: null,
    contentType: null,
    responseTimeMs: null,
    depth: null,
    hasHtml: false,
    pageTooLarge: false,
    title: null,
    xRobotsTag: null,
    robotsMetas: [],
    canonicalUrls: [],
    canonicalRaw: [],
    contentHash: null,
    internalLinks: [],
    rawInternalLinks: [],
  };
}

function derivedData(d) {
  return {
    urlType: d.urlType,
    statusClass: d.statusClass,
    crawlability: d.crawlability,
    indexability: d.indexability,
    indexabilityReasons: d.indexabilityReasons,
    robotsDirectives: d.robotsDirectives,
    noindex: d.noindex,
    nofollow: d.nofollow,
    canonicalStatus: d.canonicalStatus,
    canonicalTarget: d.canonicalTarget,
    canonicalTargetState: d.canonicalTargetState,
    redirectHops: d.redirectHops,
    inlinkCount: d.inlinkCount,
    inlinkSamples: d.inlinkSamples,
    urlVariants: d.urlVariants,
    fragmentLinks: d.fragmentLinks,
    pathDepth: d.pathDepth,
    issueCodes: d.issueCodes,
    issueCount: d.issueCount,
    topSeverity: d.topSeverity,
  };
}

function summarizeDerived(derived) {
  const c = { page: 0, indexable: 0, redirect: 0, client_error: 0, server_error: 0, failed: 0, blocked: 0, issues: 0 };
  const severity = { critical: 0, warning: 0, notice: 0 };
  const category = {};
  for (const d of derived.values()) {
    if (c[d.urlType] !== undefined) c[d.urlType] += 1;
    if (d.urlType === "page" && d.indexability === "indexable") c.indexable += 1;
    c.issues += d.issueCount;
    for (const i of d.issues) {
      severity[i.severity] = (severity[i.severity] || 0) + 1;
      category[i.category] = (category[i.category] || 0) + 1;
    }
  }
  return { ...c, issueSummary: { severity, category } };
}

function auditIssue(code, severity, title, description, recommendation, data = null) {
  return { code, severity, title, description, recommendation, data };
}

function listPreview(list, max = 3) {
  const shown = list.slice(0, max).join(", ");
  return list.length > max ? `${shown} and ${list.length - max} more` : shown;
}

// Sitemap lastmod and orphan checks
function extraSitemapIssues(sitemap, { crawlLimitReached }) {
  const issues = [];
  const entries = sitemap.entries || [];
  const invalid = [];
  const future = [];
  const cutoff = Date.now() + 24 * 60 * 60 * 1000;
  for (const e of entries) {
    const value = e.lastmod == null ? "" : String(e.lastmod).trim();
    if (!value) continue;
    if (!W3C_DATE_RE.test(value) || Number.isNaN(Date.parse(value))) invalid.push(`${e.loc} (${value.slice(0, 40)})`);
    else if (Date.parse(value) > cutoff) future.push(`${e.loc} (${value})`);
  }
  if (invalid.length) {
    issues.push(auditIssue(
      "SITEMAP_INVALID_LASTMOD", "notice", "Sitemap has invalid lastmod dates",
      `${invalid.length} sitemap URL(s) have a lastmod value that is not a W3C date, for example ${listPreview(invalid)}.`,
      "Use W3C date format, e.g. 2026-01-31 or 2026-01-31T10:00:00+00:00.",
      { invalid: invalid.length }
    ));
  }
  if (future.length) {
    issues.push(auditIssue(
      "SITEMAP_FUTURE_LASTMOD", "notice", "Sitemap has future lastmod dates",
      `${future.length} sitemap URL(s) have a lastmod date in the future, for example ${listPreview(future)}.`,
      "Set lastmod to the date the page actually changed.",
      { future: future.length }
    ));
  }
  const orphans = entries.filter((e) => e.state === "not_crawled").map((e) => e.normalizedUrl || e.loc);
  if (orphans.length) {
    issues.push(crawlLimitReached
      ? auditIssue(
        "SITEMAP_ORPHAN_PAGES", "notice", "Sitemap pages not reached by the crawl",
        `${orphans.length} sitemap URL(s) respond but were not reached by internal links, for example ${listPreview(orphans)}. The crawl hit its URL limit, so some may be linked from uncrawled pages.`,
        "Re-crawl after reducing unneeded URLs, then link any remaining pages internally.",
        { orphans: orphans.length, limitReached: true }
      )
      : auditIssue(
        "SITEMAP_ORPHAN_PAGES", "warning", "Orphan pages in sitemap",
        `${orphans.length} sitemap URL(s) respond but no crawled page links to them, for example ${listPreview(orphans)}.`,
        "Link to these pages from relevant pages, or remove them from the sitemap if they are obsolete.",
        { orphans: orphans.length, limitReached: false }
      ));
  }
  return issues;
}

function hostVariantUrls(siteObj) {
  const bare = siteObj.hostname.replace(/^www\./, "");
  const primaryKey = normalizeUrl(siteObj.toString());
  const out = [];
  for (const protocol of ["https:", "http:"]) {
    for (const host of [bare, `www.${bare}`]) {
      const u = new URL(siteObj.toString());
      u.protocol = protocol;
      u.hostname = host;
      u.port = "";
      const url = u.toString();
      if (normalizeUrl(url) !== primaryKey && !out.includes(url)) out.push(url);
    }
  }
  return out;
}

function classifyHostVariant(url, res, primaryKey, site) {
  const chain = res.redirectChain || [];
  const base = {
    url,
    httpStatus: chain.length ? chain[0].status : res.status ?? null,
    finalUrl: res.finalUrl || null,
    finalStatus: res.status ?? null,
    hops: chain.length,
    chain: chain.map((c) => ({ from: c.from, to: c.to, status: c.status })),
    error: res.error || null,
  };
  if (res.errorCode === "REDIRECT_LOOP" || res.errorCode === "TOO_MANY_REDIRECTS" || res.errorCode === "BAD_REDIRECT") {
    return { ...base, outcome: "error" };
  }
  if (!chain.length) {
    if (res.status == null) return { ...base, outcome: "unreachable" };
    if (res.status >= 200 && res.status < 300) return { ...base, outcome: "no_redirect" };
    return { ...base, outcome: "error" };
  }
  let finalHost = null;
  try { finalHost = new URL(res.finalUrl).hostname; } catch { finalHost = null; }
  if (res.offSite || !finalHost || siteKey(finalHost) !== site) return { ...base, outcome: "wrong_target" };
  if (res.status == null || res.status >= 400) return { ...base, outcome: "error" };
  if (normalizeUrl(res.finalUrl) !== primaryKey) return { ...base, outcome: "wrong_target" };
  return { ...base, outcome: "ok" };
}

// Protocol and host consistency
async function auditHostVariants(siteObj, guard) {
  const primaryKey = normalizeUrl(siteObj.toString());
  const site = siteKey(siteObj.hostname);
  const urls = hostVariantUrls(siteObj);
  const variants = await Promise.all(urls.map(async (url) => {
    let res;
    try {
      res = await fetchPage(url, {
        guard,
        timeoutMs: HOST_PROBE_TIMEOUT_MS,
        maxBytes: 64 * 1024,
        canFollow: (u) => /^https?:$/.test(u.protocol) && siteKey(u.hostname) === site,
      });
    } catch (err) {
      res = { status: null, redirectChain: [], error: err.message };
    }
    return classifyHostVariant(url, res, primaryKey, site);
  }));

  const issues = [];
  const pick = (outcome) => variants.filter((v) => v.outcome === outcome).map((v) => v.url);
  const noRedirect = pick("no_redirect");
  const wrong = pick("wrong_target");
  const errors = pick("error");
  if (noRedirect.length) {
    issues.push(auditIssue(
      "HOST_VARIANT_NO_REDIRECT", "warning", "Site is served on multiple host/protocol versions",
      `${listPreview(noRedirect)} return${noRedirect.length === 1 ? "s" : ""} a page without redirecting to ${primaryKey}.`,
      `Add a 301 redirect from every variant to ${primaryKey}.`,
      { urls: noRedirect }
    ));
  }
  if (wrong.length) {
    const detail = variants.filter((v) => v.outcome === "wrong_target").map((v) => `${v.url} → ${v.finalUrl || "unknown"}`);
    issues.push(auditIssue(
      "HOST_VARIANT_WRONG_TARGET", "warning", "Host/protocol variant redirects to a different URL",
      `${listPreview(detail)}; expected ${primaryKey}.`,
      `Redirect each variant straight to ${primaryKey}.`,
      { urls: wrong }
    ));
  }
  if (errors.length) {
    issues.push(auditIssue(
      "HOST_VARIANT_ERROR", "warning", "Host/protocol variant returns an error",
      `${listPreview(errors)} end${errors.length === 1 ? "s" : ""} in an error or redirect loop.`,
      `Fix the variant so it redirects to ${primaryKey}.`,
      { urls: errors }
    ));
  }
  const temporary = variants.filter((v) => v.outcome === "ok" && v.chain.some((c) => c.status === 302 || c.status === 307)).map((v) => v.url);
  if (temporary.length) {
    issues.push(auditIssue(
      "HOST_VARIANT_TEMP_REDIRECT", "notice", "Host/protocol variant uses a temporary redirect",
      `${listPreview(temporary)} use${temporary.length === 1 ? "s" : ""} a 302/307 redirect to ${primaryKey}.`,
      "Use a permanent 301/308 redirect.",
      { urls: temporary }
    ));
  }
  const chained = variants.filter((v) => v.outcome === "ok" && v.hops > 1).map((v) => `${v.url} (${v.hops} hops)`);
  if (chained.length) {
    issues.push(auditIssue(
      "HOST_VARIANT_REDIRECT_CHAIN", "notice", "Host/protocol variant uses a redirect chain",
      `${listPreview(chained)}.`,
      `Redirect in a single hop to ${primaryKey}.`,
      { urls: chained }
    ));
  }
  if (siteObj.protocol === "http:") {
    const httpsLive = variants.some((v) => v.url.startsWith("https:") && v.finalStatus != null && v.finalStatus < 400);
    issues.push(auditIssue(
      "HOST_NOT_HTTPS", "warning", "Primary URL does not use HTTPS",
      httpsLive ? `The site resolves to ${primaryKey}, although an HTTPS version responds.` : `The site resolves to ${primaryKey}; no working HTTPS version was found.`,
      "Serve the site over HTTPS and redirect HTTP to it.",
      { httpsAvailable: httpsLive }
    ));
  }
  return { primaryUrl: primaryKey, variants, issues, checkedAt: new Date().toISOString() };
}

const INPUT_SELECT = {
  id: true, url: true, urlType: true, isRedirect: true, httpStatus: true, finalStatus: true, finalUrl: true,
  redirectChain: true, fetchError: true, fetchErrorCode: true, depth: true, hasHtml: true, pageTooLarge: true,
  xRobotsTag: true, robotsMetas: true, canonicalUrls: true, canonicalRaw: true, contentHash: true,
  internalLinks: true, rawInternalLinks: true, noindex: true,
};

module.exports = function registerSeoTechnicalRoutes(router, { prisma, getSeoScopedProject }) {
  async function resolveProject(req, source) {
    const seoProjectId = toInt(source.seoProjectId);
    if (!seoProjectId) throw httpError(400, "seoProjectId required", "PROJECT_REQUIRED");
    const hasClient = source.clientId !== undefined && source.clientId !== "" && source.clientId !== null;
    const clientId = hasClient ? toInt(source.clientId) : null;
    if (hasClient && clientId === null) throw httpError(404, "SEO project not found", "PROJECT_NOT_FOUND");
    const project = await getSeoScopedProject(req.user, seoProjectId, clientId);
    if (!project) throw httpError(404, "SEO project not found", "PROJECT_NOT_FOUND");
    return project;
  }

  // URL lookup with project isolation
  async function resolveUrl(req, source) {
    const urlId = toInt(req.params.urlId);
    if (!urlId) throw httpError(404, "URL not found", "URL_NOT_FOUND");
    const row = await prisma.seoTechnicalUrl.findUnique({ where: { id: urlId } });
    if (!row) throw httpError(404, "URL not found", "URL_NOT_FOUND");
    const expected = source.seoProjectId !== undefined && source.seoProjectId !== "" ? toInt(source.seoProjectId) : null;
    if (expected !== null && expected !== row.seoProjectId) throw httpError(404, "URL not found", "URL_NOT_FOUND");
    const project = await resolveProject(req, { seoProjectId: row.seoProjectId, clientId: source.clientId });
    return { row, project };
  }

  async function expireStale(seoProjectId) {
    const cutoff = new Date(Date.now() - STALE_CRAWL_MS);
    const stale = await prisma.seoTechnicalCrawl.findMany({
      where: { seoProjectId, status: { in: ACTIVE_STATUSES }, updatedAt: { lt: cutoff } },
      select: { id: true },
    });
    const ids = stale.map((s) => s.id).filter((id) => !activeCrawls.has(id));
    if (!ids.length) return;
    await prisma.seoTechnicalCrawl.updateMany({
      where: { id: { in: ids } },
      data: { status: "failed", errorMessage: "Crawl was interrupted before it finished.", finishedAt: new Date() },
    });
  }

  async function findActive(seoProjectId) {
    await expireStale(seoProjectId);
    return prisma.seoTechnicalCrawl.findFirst({
      where: { seoProjectId, status: { in: ACTIVE_STATUSES } },
      orderBy: { id: "desc" },
    });
  }

  // Same-site canonical targets not crawled
  function missingCanonicalTargets(records, site) {
    const known = new Set(records.map((r) => r.url));
    const wanted = new Set();
    for (const r of records) {
      for (const raw of r.canonicalUrls || []) {
        const target = normalizeUrl(raw);
        if (!target || known.has(target) || wanted.has(target)) continue;
        try {
          if (siteKey(new URL(target).hostname) !== site) continue;
        } catch {
          continue;
        }
        wanted.add(target);
      }
    }
    return [...wanted];
  }

  function siteOf(project, primaryUrl) {
    const base = normalizeUrl(primaryUrl || project.websiteUrl) || project.websiteUrl;
    return new URL(base);
  }

  async function canonicalProbes(project, records, primaryUrl, guard) {
    if (!CANONICAL_PROBE_LIMIT) return new Map();
    let site;
    try {
      site = siteKey(siteOf(project, primaryUrl).hostname);
    } catch {
      return new Map();
    }
    const targets = missingCanonicalTargets(records, site);
    if (!targets.length) return new Map();
    return probeCanonicalTargets(targets, { guard, limit: CANONICAL_PROBE_LIMIT });
  }

  function canonicalSummary(rows) {
    const counts = {};
    for (const state of CANONICAL_STATES) counts[state] = 0;
    for (const row of rows) {
      if (row.urlType !== "page") continue;
      const state = row.canonicalStatus || "missing";
      counts[state] = (counts[state] || 0) + 1;
    }
    return counts;
  }

  // robots.txt and sitemap audit
  async function runSiteAudit(project, { crawlId, primaryUrl, rows, guard, crawlLimitReached = false }) {
    const siteObj = siteOf(project, primaryUrl);
    const origin = siteObj.origin;
    const site = siteKey(siteObj.hostname);

    const crawledUrls = new Map();
    for (const row of rows) {
      crawledUrls.set(row.url, {
        urlType: row.urlType,
        httpStatus: row.httpStatus ?? null,
        finalUrl: row.finalUrl || null,
        noindex: Boolean(row.noindex),
        fetchError: row.fetchError || null,
        inlinkCount: row.inlinkCount || 0,
      });
    }

    const important = rows
      .filter((r) => r.urlType === "page")
      .sort((a, b) => (b.inlinkCount || 0) - (a.inlinkCount || 0))
      .slice(0, 25)
      .map((r) => r.url);

    const robots = await auditRobots({
      origin,
      guard,
      urls: [...crawledUrls.keys()].slice(0, 500),
      importantUrls: important,
    });

    const robotsCheck = robots.state === "found"
      ? (url) => isAllowedForAgent(robots.groups, "googlebot", url).allowed
      : null;

    const sitemap = await auditSitemaps({
      origin,
      guard,
      site,
      declaredSitemaps: robots.sitemaps || [],
      crawledUrls,
      robotsCheck,
    });

    let hostVariants = null;
    try {
      hostVariants = await auditHostVariants(siteObj, guard);
    } catch (err) {
      console.error("[seo-technical] host variant check failed:", err.message);
    }
    const sitemapIssues = [...(sitemap.issues || []), ...extraSitemapIssues(sitemap, { crawlLimitReached })];

    const audit = {
      crawlId: crawlId ?? null,
      siteUrl: project.websiteUrl,
      origin,
      robotsUrl: robots.robotsUrl,
      robotsState: robots.state,
      robotsHttpStatus: robots.httpStatus ?? null,
      robotsFinalUrl: robots.finalUrl || null,
      robotsError: robots.error || null,
      robotsContent: robots.content || null,
      robotsGroups: robots.groups || [],
      robotsAgentSummaries: robots.agentSummaries || [],
      robotsSitemaps: robots.sitemaps || [],
      robotsRuleCount: robots.ruleCount || 0,
      robotsBlockedCount: robots.blockedCount || 0,
      robotsCheckedCount: robots.checkedUrlCount || 0,
      robotsBlockedUrls: robots.blockedUrls || [],
      robotsGoogleBlocked: Boolean(robots.googleBlockedSiteWide),
      robotsIssues: robots.issues || [],
      sitemapState: sitemap.state,
      sitemapFiles: sitemap.files || [],
      sitemapFileCount: sitemap.fileCount || 0,
      sitemapOkFileCount: sitemap.okFileCount || 0,
      sitemapIndexCount: sitemap.indexFileCount || 0,
      sitemapDeclaredCount: sitemap.declaredCount || 0,
      sitemapTotalUrls: sitemap.counts.totalEntries,
      sitemapUniqueUrls: sitemap.counts.uniqueEntries,
      sitemapDuplicates: sitemap.counts.duplicates,
      sitemapInvalid: sitemap.counts.invalid,
      sitemapOffsite: sitemap.counts.offsite,
      sitemapBroken: sitemap.counts.broken,
      sitemapServerErrors: sitemap.counts.serverErrors,
      sitemapRedirects: sitemap.counts.redirects,
      sitemapBlocked: sitemap.counts.blocked,
      sitemapNoindex: sitemap.counts.noindex,
      sitemapFailed: sitemap.counts.failed,
      sitemapOk: sitemap.counts.ok,
      sitemapNotCrawled: sitemap.counts.notCrawled,
      sitemapUnchecked: sitemap.counts.unchecked,
      sitemapInCrawl: sitemap.counts.inCrawl,
      sitemapProbedCount: sitemap.probedCount || 0,
      crawledNotInSitemap: sitemap.crawledNotInSitemap || 0,
      missingFromSitemap: sitemap.missingFromSitemap || [],
      sitemapIssues,
      hostVariants,
      canonicalCounts: canonicalSummary(rows),
      checkedAt: new Date(),
    };

    const saved = await prisma.seoTechnicalSiteAudit.upsert({
      where: { seoProjectId: project.id },
      create: { ...audit, seoProjectId: project.id },
      update: audit,
    });
    await prisma.seoTechnicalSitemapUrl.deleteMany({ where: { seoProjectId: project.id } });
    const entries = (sitemap.storedEntries || []).map((e) => ({
      seoProjectId: project.id,
      auditId: saved.id,
      sitemapUrl: e.sitemapUrl,
      loc: e.loc,
      normalizedUrl: e.normalizedUrl,
      state: e.state,
      httpStatus: e.httpStatus,
      finalUrl: e.finalUrl,
      detail: e.detail,
      inCrawl: e.inCrawl,
      occurrences: e.occurrences,
      lastmod: e.lastmod,
    }));
    for (let i = 0; i < entries.length; i += SITEMAP_ENTRY_CHUNK) {
      await prisma.seoTechnicalSitemapUrl.createMany({ data: entries.slice(i, i + SITEMAP_ENTRY_CHUNK) });
    }
    return saved;
  }

  // Rebuild issues from stored URLs
  async function reanalyze(project, crawlId, primaryUrl, probes = new Map()) {
    const rows = await prisma.seoTechnicalUrl.findMany({
      where: { seoProjectId: project.id, inLatestCrawl: true },
      select: INPUT_SELECT,
    });
    const derived = analyzeTechnical(rows, { websiteUrl: project.websiteUrl, primaryUrl, probes });
    const updates = rows.map((r) => ({ id: r.id, data: derivedData(derived.get(r.url)) }));
    for (let i = 0; i < updates.length; i += SAVE_CHUNK) {
      await prisma.$transaction(
        updates.slice(i, i + SAVE_CHUNK).map((u) => prisma.seoTechnicalUrl.update({ where: { id: u.id }, data: u.data }))
      );
    }
    const issueRows = [];
    for (const r of rows) {
      for (const issue of derived.get(r.url).issues) {
        issueRows.push({
          seoProjectId: project.id,
          urlId: r.id,
          crawlId,
          code: issue.code,
          category: issue.category,
          severity: issue.severity,
          title: issue.title,
          description: issue.description,
          recommendation: issue.recommendation,
          data: issue.data ?? undefined,
        });
      }
    }
    await prisma.seoTechnicalIssue.deleteMany({ where: { seoProjectId: project.id } });
    for (let i = 0; i < issueRows.length; i += ISSUE_CHUNK) {
      await prisma.seoTechnicalIssue.createMany({ data: issueRows.slice(i, i + ISSUE_CHUNK) });
    }
    return summarizeDerived(derived);
  }

  async function saveResult(project, crawl, result, touch, guard) {
    const inputs = [];
    const seen = new Set();
    for (const p of result.pages) {
      if (p.skip || seen.has(p.url)) continue;
      seen.add(p.url);
      inputs.push(toInput(p));
    }
    for (const url of result.blockedUrls || []) {
      if (seen.has(url)) continue;
      seen.add(url);
      inputs.push(blockedInput(url));
    }
    const probes = await canonicalProbes(project, inputs, result.primaryUrl, guard);
    const derived = analyzeTechnical(inputs, { websiteUrl: project.websiteUrl, primaryUrl: result.primaryUrl, probes });
    const now = new Date();
    let saved = 0;
    for (let i = 0; i < inputs.length; i += SAVE_CHUNK) {
      const chunk = inputs.slice(i, i + SAVE_CHUNK);
      await prisma.$transaction(chunk.map((input) => {
        const { urlType: ignored, ...rest } = input;
        const data = {
          ...rest,
          ...derivedData(derived.get(input.url)),
          lastCrawlId: crawl.id,
          lastCrawledAt: now,
          inLatestCrawl: true,
        };
        return prisma.seoTechnicalUrl.upsert({
          where: { seoProjectId_url: { seoProjectId: project.id, url: input.url } },
          create: { ...data, seoProjectId: project.id },
          update: data,
          select: { id: true },
        });
      }));
      saved += chunk.length;
      await touch({ urlsSaved: saved });
    }
    await prisma.seoTechnicalUrl.updateMany({
      where: { seoProjectId: project.id, OR: [{ lastCrawlId: { not: crawl.id } }, { lastCrawlId: null }] },
      data: { inLatestCrawl: false },
    });
    const counts = await reanalyze(project, crawl.id, result.primaryUrl, probes);
    const rows = await prisma.seoTechnicalUrl.findMany({
      where: { seoProjectId: project.id, inLatestCrawl: true },
      select: {
        url: true, urlType: true, httpStatus: true, finalUrl: true, noindex: true,
        fetchError: true, inlinkCount: true, canonicalStatus: true,
      },
    });
    try {
      await runSiteAudit(project, { crawlId: crawl.id, primaryUrl: result.primaryUrl, rows, guard, crawlLimitReached: Boolean(result.limitReached) });
    } catch (err) {
      console.error("[seo-technical] site audit failed:", err.message);
    }
    return { saved, counts };
  }

  async function runCrawl(project, crawl) {
    const state = { discovered: 1, fetched: 0, lastWrite: 0, writing: Promise.resolve() };
    const write = (data) => {
      state.writing = state.writing
        .then(() => prisma.seoTechnicalCrawl.update({ where: { id: crawl.id }, data }))
        .catch((err) => console.error("[seo-technical] progress write failed:", err.message));
      return state.writing;
    };
    const heartbeat = setInterval(() => {
      write({ urlsDiscovered: state.discovered, urlsFetched: state.fetched });
    }, HEARTBEAT_MS);
    const guard = createUrlGuard();
    try {
      const result = await crawlWebsite(project.websiteUrl, {
        guard,
        onProgress: ({ discovered, crawled }) => {
          state.discovered = discovered;
          state.fetched = crawled;
          if (Date.now() - state.lastWrite < PROGRESS_WRITE_MS) return;
          state.lastWrite = Date.now();
          write({ urlsDiscovered: discovered, urlsFetched: crawled });
        },
      });
      await state.writing;
      await write({
        urlsDiscovered: state.discovered + (result.blockedUrls || []).length,
        urlsFetched: result.fetched,
        primaryUrl: result.primaryUrl,
        limitReached: result.limitReached,
        nonHtmlSkipped: result.skipped.nonHtml,
      });
      const { saved, counts } = await saveResult(project, crawl, result, (data) => write(data), guard);
      await state.writing;
      await prisma.seoTechnicalCrawl.update({
        where: { id: crawl.id },
        data: {
          status: "completed",
          urlsSaved: saved,
          pagesCrawlable: counts.page,
          pagesIndexable: counts.indexable,
          redirects: counts.redirect,
          brokenUrls: counts.client_error,
          serverErrors: counts.server_error,
          failedUrls: counts.failed,
          blockedUrls: counts.blocked,
          issuesFound: counts.issues,
          issueSummary: counts.issueSummary,
          finishedAt: new Date(),
        },
      });
      console.log("[seo-technical] crawl done", JSON.stringify({ seoProjectId: project.id, crawlId: crawl.id, saved, issues: counts.issues }));
    } catch (err) {
      const safe = SAFE_ERROR_CODES.has(err.code);
      if (!safe) console.error("[seo-technical] crawl failed:", err);
      await state.writing;
      await prisma.seoTechnicalCrawl.update({
        where: { id: crawl.id },
        data: {
          status: "failed",
          errorMessage: safe ? err.message : "Crawl failed unexpectedly. Please try again.",
          finishedAt: new Date(),
        },
      }).catch((e) => console.error("[seo-technical] could not mark crawl failed:", e.message));
    } finally {
      clearInterval(heartbeat);
      activeCrawls.delete(crawl.id);
      lockedProjects.delete(project.id);
    }
  }

  router.get("/technical/summary", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      const [activeCrawl, latestCrawl, lastCompleted] = await Promise.all([
        findActive(project.id),
        prisma.seoTechnicalCrawl.findFirst({ where: { seoProjectId: project.id }, orderBy: { id: "desc" } }),
        prisma.seoTechnicalCrawl.findFirst({ where: { seoProjectId: project.id, status: "completed" }, orderBy: { id: "desc" } }),
      ]);
      const latest = { seoProjectId: project.id, inLatestCrawl: true };
      const [typeRows, pageIndexRows, statusRows, severityRows, categoryRows, codeRows, discovered, maxDepth, withVariants, withFragments] = await Promise.all([
        prisma.seoTechnicalUrl.groupBy({ by: ["urlType"], where: latest, _count: { _all: true } }),
        prisma.seoTechnicalUrl.groupBy({ by: ["indexability"], where: { ...latest, urlType: "page" }, _count: { _all: true } }),
        prisma.seoTechnicalUrl.groupBy({ by: ["statusClass"], where: latest, _count: { _all: true } }),
        prisma.seoTechnicalIssue.groupBy({ by: ["severity"], where: { seoProjectId: project.id }, _count: { _all: true } }),
        prisma.seoTechnicalIssue.groupBy({ by: ["category"], where: { seoProjectId: project.id }, _count: { _all: true } }),
        prisma.seoTechnicalIssue.groupBy({ by: ["code"], where: { seoProjectId: project.id }, _count: { _all: true } }),
        prisma.seoTechnicalUrl.count({ where: latest }),
        prisma.seoTechnicalUrl.aggregate({ where: { ...latest, urlType: "page" }, _max: { depth: true, pathDepth: true } }),
        prisma.seoTechnicalUrl.count({ where: { ...latest, NOT: { urlVariants: { isEmpty: true } } } }),
        prisma.seoTechnicalUrl.count({ where: { ...latest, fragmentLinks: { gt: 0 } } }),
      ]);
      const [siteAudit, canonicalRows] = await Promise.all([
        prisma.seoTechnicalSiteAudit.findUnique({ where: { seoProjectId: project.id } }),
        prisma.seoTechnicalUrl.groupBy({ by: ["canonicalStatus"], where: { ...latest, urlType: "page" }, _count: { _all: true } }),
      ]);
      const canonicalCounts = {};
      for (const state of CANONICAL_STATES) canonicalCounts[state] = 0;
      for (const row of canonicalRows) {
        const key = row.canonicalStatus || "missing";
        canonicalCounts[key] = (canonicalCounts[key] || 0) + row._count._all;
      }
      const byType = Object.fromEntries(typeRows.map((r) => [r.urlType, r._count._all]));
      const pageIndex = Object.fromEntries(pageIndexRows.map((r) => [r.indexability, r._count._all]));
      const severities = Object.fromEntries(severityRows.map((r) => [r.severity, r._count._all]));
      res.json({
        project: {
          id: project.id,
          name: project.name,
          websiteUrl: project.websiteUrl,
          location: project.location,
          clientId: project.clientId,
        },
        activeCrawl: mapCrawl(activeCrawl),
        latestCrawl: mapCrawl(latestCrawl),
        lastCompletedCrawl: mapCrawl(lastCompleted),
        metrics: {
          urlsDiscovered: discovered,
          crawlablePages: byType.page || 0,
          indexablePages: pageIndex.indexable || 0,
          nonIndexablePages: pageIndex.not_indexable || 0,
          unknownIndexability: pageIndex.unknown || 0,
          redirects: byType.redirect || 0,
          brokenUrls: byType.client_error || 0,
          serverErrors: byType.server_error || 0,
          failedUrls: byType.failed || 0,
          blockedUrls: byType.blocked || 0,
          otherUrls: byType.other || 0,
          technicalIssues: Object.values(severities).reduce((a, b) => a + b, 0),
        },
        statusClasses: Object.fromEntries(statusRows.map((r) => [r.statusClass, r._count._all])),
        severityCounts: severities,
        categoryCounts: Object.fromEntries(categoryRows.map((r) => [r.category, r._count._all])),
        issueCounts: Object.fromEntries(codeRows.map((r) => [r.code, r._count._all])),
        structure: {
          maxClickDepth: maxDepth._max.depth,
          maxPathDepth: maxDepth._max.pathDepth,
          urlsWithVariants: withVariants,
          urlsLinkedWithFragments: withFragments,
        },
        canonicalCounts,
        canonicalLabels: CANONICAL_STATE_LABELS,
        siteAudit: siteAudit ? {
          checkedAt: siteAudit.checkedAt,
          robotsState: siteAudit.robotsState,
          robotsBlockedCount: siteAudit.robotsBlockedCount,
          robotsGoogleBlocked: siteAudit.robotsGoogleBlocked,
          robotsIssueCount: (siteAudit.robotsIssues || []).length,
          sitemapState: siteAudit.sitemapState,
          sitemapFileCount: siteAudit.sitemapOkFileCount,
          sitemapUrlCount: siteAudit.sitemapUniqueUrls,
          sitemapIssueCount: (siteAudit.sitemapIssues || []).length,
          orphanPages: siteAudit.sitemapNotCrawled,
          hostVariantIssueCount: (siteAudit.hostVariants?.issues || []).length,
        } : null,
        issueTypes: Object.entries(TECH_ISSUES).map(([code, r]) => ({ code, ...r })),
        categories: CATEGORIES,
        thresholds: TECH_THRESHOLDS,
        limits: { maxPages: CRAWL_LIMITS.maxPages },
      });
    } catch (err) {
      sendError(res, err, "summary");
    }
  });

  router.post("/technical/crawls", async (req, res) => {
    let project = null;
    let locked = false;
    try {
      project = await resolveProject(req, req.body || {});
      if (!project.websiteUrl) throw httpError(400, "This project has no website URL set", "MISSING_WEBSITE_URL");
      const startUrl = normalizeUrl(project.websiteUrl);
      if (!startUrl) throw httpError(400, "This project's website URL is invalid", "INVALID_WEBSITE_URL");
      if (lockedProjects.has(project.id)) throw httpError(409, "A technical crawl is already running for this project", "CRAWL_RUNNING");
      lockedProjects.add(project.id);
      locked = true;
      if (await findActive(project.id)) throw httpError(409, "A technical crawl is already running for this project", "CRAWL_RUNNING");
      if (activeCrawls.size >= MAX_ACTIVE_CRAWLS) {
        throw httpError(429, "The crawler is busy with other projects. Please try again in a few minutes.", "CRAWLER_BUSY");
      }
      try {
        await createUrlGuard()(new URL(startUrl));
      } catch (err) {
        throw httpError(400, err.message, err.code || "INVALID_WEBSITE_URL");
      }
      const crawl = await prisma.seoTechnicalCrawl.create({
        data: {
          seoProjectId: project.id,
          status: "running",
          startUrl,
          maxPages: CRAWL_LIMITS.maxPages,
          startedById: req.user?.id ?? null,
        },
      });
      activeCrawls.set(crawl.id, project.id);
      locked = false;
      console.log("[seo-technical] crawl start", JSON.stringify({ seoProjectId: project.id, crawlId: crawl.id, startUrl }));
      setImmediate(() => { runCrawl(project, crawl); });
      res.status(202).json(mapCrawl(crawl));
    } catch (err) {
      if (locked && project) lockedProjects.delete(project.id);
      sendError(res, err, "start crawl");
    }
  });

  router.get("/technical/crawls", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      await expireStale(project.id);
      const rows = await prisma.seoTechnicalCrawl.findMany({
        where: { seoProjectId: project.id },
        orderBy: { id: "desc" },
        take: 20,
      });
      res.json(rows.map(mapCrawl));
    } catch (err) {
      sendError(res, err, "crawl history");
    }
  });

  router.get("/technical/crawls/latest", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      await expireStale(project.id);
      const crawl = await prisma.seoTechnicalCrawl.findFirst({ where: { seoProjectId: project.id }, orderBy: { id: "desc" } });
      res.json(mapCrawl(crawl));
    } catch (err) {
      sendError(res, err, "latest crawl");
    }
  });

  router.get("/technical/crawls/:crawlId", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      const crawlId = toInt(req.params.crawlId);
      if (!crawlId) throw httpError(404, "Crawl not found", "CRAWL_NOT_FOUND");
      await expireStale(project.id);
      const crawl = await prisma.seoTechnicalCrawl.findFirst({ where: { id: crawlId, seoProjectId: project.id } });
      if (!crawl) throw httpError(404, "Crawl not found", "CRAWL_NOT_FOUND");
      res.json(mapCrawl(crawl));
    } catch (err) {
      sendError(res, err, "crawl status");
    }
  });

  router.get("/technical/issues", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      const q = req.query;
      const page = Math.max(1, toInt(q.page) || 1);
      const pageSize = Math.min(100, Math.max(1, toInt(q.pageSize) || 10));
      const where = { seoProjectId: project.id };
      if (q.severity) {
        if (!SEVERITIES.includes(q.severity)) throw httpError(400, "Invalid severity filter", "INVALID_SEVERITY");
        where.severity = q.severity;
      }
      if (q.category) {
        if (!CATEGORIES.includes(q.category)) throw httpError(400, "Invalid category filter", "INVALID_CATEGORY");
        where.category = q.category;
      }
      if (q.code) {
        if (!TECH_ISSUES[q.code]) throw httpError(400, "Invalid issue filter", "INVALID_ISSUE");
        where.code = q.code;
      }
      if (q.urlId) {
        const urlId = toInt(q.urlId);
        if (!urlId) throw httpError(400, "Invalid URL filter", "INVALID_URL_ID");
        where.urlId = urlId;
      }
      const search = typeof q.search === "string" ? q.search.trim().slice(0, 200) : "";
      if (search) {
        where.OR = [
          { url: { url: { contains: search, mode: "insensitive" } } },
          { title: { contains: search, mode: "insensitive" } },
          { description: { contains: search, mode: "insensitive" } },
        ];
      }
      const total = await prisma.seoTechnicalIssue.count({ where });
      const rows = await prisma.seoTechnicalIssue.findMany({
        where,
        include: { url: { select: { url: true, httpStatus: true, urlType: true } } },
        orderBy: [{ id: "asc" }],
      });
      rows.sort((a, b) => (SEVERITY_ORDER_SQL[a.severity] - SEVERITY_ORDER_SQL[b.severity])
        || a.category.localeCompare(b.category)
        || a.url.url.localeCompare(b.url.url)
        || a.id - b.id);
      const items = rows.slice((page - 1) * pageSize, page * pageSize).map((r) => mapIssue(r, r.url));
      res.json({ items, total, page, pageSize });
    } catch (err) {
      sendError(res, err, "issues");
    }
  });

  router.get("/technical/urls", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      const q = req.query;
      const page = Math.max(1, toInt(q.page) || 1);
      const pageSize = Math.min(100, Math.max(1, toInt(q.pageSize) || 10));
      const where = { seoProjectId: project.id };
      if (q.presence === "missing") where.inLatestCrawl = false;
      else if (q.presence !== "all") where.inLatestCrawl = true;
      const checks = [
        ["urlType", URL_TYPES, "type"],
        ["crawlability", CRAWLABILITY, "crawlability"],
        ["indexability", INDEXABILITY, "indexability"],
        ["statusClass", STATUS_CLASSES, "statusClass"],
      ];
      for (const [field, allowed, param] of checks) {
        if (!q[param]) continue;
        if (!allowed.includes(q[param])) throw httpError(400, `Invalid ${param} filter`, "INVALID_FILTER");
        where[field] = q[param];
      }
      if (q.hasIssues === "true") where.issueCount = { gt: 0 };
      const search = typeof q.search === "string" ? q.search.trim().slice(0, 200) : "";
      if (search) {
        where.OR = [
          { url: { contains: search, mode: "insensitive" } },
          { finalUrl: { contains: search, mode: "insensitive" } },
        ];
      }
      const sorts = {
        url: { url: q.dir === "desc" ? "desc" : "asc" },
        status: { httpStatus: { sort: q.dir === "desc" ? "desc" : "asc", nulls: "last" } },
        issues: { issueCount: q.dir === "asc" ? "asc" : "desc" },
        inlinks: { inlinkCount: q.dir === "asc" ? "asc" : "desc" },
        depth: { depth: { sort: q.dir === "desc" ? "desc" : "asc", nulls: "last" } },
      };
      const orderBy = [sorts[q.sort] || sorts.url, { id: "asc" }];
      const [total, rows] = await Promise.all([
        prisma.seoTechnicalUrl.count({ where }),
        prisma.seoTechnicalUrl.findMany({ where, orderBy, skip: (page - 1) * pageSize, take: pageSize }),
      ]);
      res.json({ items: rows.map(mapUrlRow), total, page, pageSize });
    } catch (err) {
      sendError(res, err, "urls");
    }
  });

  router.get("/technical/urls/:urlId", async (req, res) => {
    try {
      const { row } = await resolveUrl(req, req.query);
      const issues = await prisma.seoTechnicalIssue.findMany({ where: { urlId: row.id, seoProjectId: row.seoProjectId } });
      const rank = { critical: 0, warning: 1, notice: 2 };
      issues.sort((a, b) => rank[a.severity] - rank[b.severity] || a.id - b.id);
      res.json({
        ...mapUrlRow(row),
        redirectChain: row.redirectChain || [],
        fetchError: row.fetchError,
        fetchErrorCode: row.fetchErrorCode,
        contentType: row.contentType,
        responseTimeMs: row.responseTimeMs,
        pathDepth: row.pathDepth,
        title: row.title,
        xRobotsTag: row.xRobotsTag,
        robotsMetas: row.robotsMetas || [],
        robotsDirectives: row.robotsDirectives,
        canonicalUrls: row.canonicalUrls,
        canonicalRaw: row.canonicalRaw,
        indexabilityReasons: row.indexabilityReasons,
        internalLinkCount: row.internalLinks.length,
        inlinkSamples: row.inlinkSamples,
        urlVariants: row.urlVariants,
        fragmentLinks: row.fragmentLinks,
        firstSeenAt: row.firstSeenAt,
        issues: issues.map((i) => mapIssue(i, row)),
        thresholds: TECH_THRESHOLDS,
      });
    } catch (err) {
      sendError(res, err, "url detail");
    }
  });

  router.post("/technical/urls/:urlId/recrawl", async (req, res) => {
    let project = null;
    let locked = false;
    try {
      const resolved = await resolveUrl(req, req.body || {});
      project = resolved.project;
      const { row } = resolved;
      if (row.urlType === "blocked") throw httpError(400, "This URL is blocked by robots.txt and is not fetched", "URL_BLOCKED");
      if (!project.websiteUrl) throw httpError(400, "This project has no website URL set", "MISSING_WEBSITE_URL");
      if (lockedProjects.has(project.id)) throw httpError(409, "A technical crawl is already running for this project", "CRAWL_RUNNING");
      lockedProjects.add(project.id);
      locked = true;
      if (await findActive(project.id)) throw httpError(409, "A technical crawl is already running for this project", "CRAWL_RUNNING");

      let result;
      try {
        result = await crawlSinglePage(row.url, project.websiteUrl, { timeoutMs: 10000 });
      } catch (err) {
        throw httpError(400, err.message, err.code || "RECRAWL_FAILED");
      }
      const input = result.skip
        ? { ...toInput({ ...result, kind: "error", extracted: null }), pageTooLarge: false, fetchError: `Not an HTML page (${result.contentType || "unknown type"})` }
        : toInput({ ...result, depth: row.depth });
      input.depth = row.depth;
      const lastCompleted = await prisma.seoTechnicalCrawl.findFirst({
        where: { seoProjectId: project.id, status: "completed" },
        orderBy: { id: "desc" },
      });
      await prisma.seoTechnicalUrl.update({
        where: { id: row.id },
        data: { ...input, lastCrawledAt: new Date(), inLatestCrawl: true },
      });
      await reanalyze(project, lastCompleted?.id ?? null, lastCompleted?.primaryUrl ?? null);
      const updated = await prisma.seoTechnicalUrl.findUnique({ where: { id: row.id } });
      res.json(mapUrlRow(updated));
    } catch (err) {
      sendError(res, err, "recrawl url");
    } finally {
      if (locked && project) lockedProjects.delete(project.id);
    }
  });

  function mapRobots(a) {
    if (!a) return null;
    return {
      seoProjectId: a.seoProjectId,
      robotsUrl: a.robotsUrl,
      state: a.robotsState,
      httpStatus: a.robotsHttpStatus,
      finalUrl: a.robotsFinalUrl,
      error: a.robotsError,
      content: a.robotsContent,
      groups: a.robotsGroups || [],
      agentSummaries: a.robotsAgentSummaries || [],
      sitemaps: a.robotsSitemaps || [],
      ruleCount: a.robotsRuleCount,
      blockedCount: a.robotsBlockedCount,
      checkedCount: a.robotsCheckedCount,
      blockedUrls: a.robotsBlockedUrls || [],
      googleBlockedSiteWide: a.robotsGoogleBlocked,
      issues: a.robotsIssues || [],
      checkedAt: a.checkedAt,
    };
  }

  function mapSitemap(a) {
    if (!a) return null;
    return {
      seoProjectId: a.seoProjectId,
      state: a.sitemapState,
      files: a.sitemapFiles || [],
      declaredInRobots: a.robotsSitemaps || [],
      counts: {
        files: a.sitemapFileCount,
        okFiles: a.sitemapOkFileCount,
        indexFiles: a.sitemapIndexCount,
        declared: a.sitemapDeclaredCount,
        totalUrls: a.sitemapTotalUrls,
        uniqueUrls: a.sitemapUniqueUrls,
        duplicates: a.sitemapDuplicates,
        invalid: a.sitemapInvalid,
        offsite: a.sitemapOffsite,
        broken: a.sitemapBroken,
        serverErrors: a.sitemapServerErrors,
        redirects: a.sitemapRedirects,
        blocked: a.sitemapBlocked,
        noindex: a.sitemapNoindex,
        failed: a.sitemapFailed,
        ok: a.sitemapOk,
        notCrawled: a.sitemapNotCrawled,
        unchecked: a.sitemapUnchecked,
        inCrawl: a.sitemapInCrawl,
        probed: a.sitemapProbedCount,
        crawledNotInSitemap: a.crawledNotInSitemap,
      },
      missingFromSitemap: a.missingFromSitemap || [],
      issues: a.sitemapIssues || [],
      stateLabels: SITEMAP_STATE_LABELS,
      limits: {
        maxFiles: SITEMAP_LIMITS.maxFiles,
        maxUrls: SITEMAP_LIMITS.maxUrls,
        maxProbes: SITEMAP_LIMITS.maxProbes,
        maxStoredEntries: SITEMAP_LIMITS.maxStoredEntries,
      },
      checkedAt: a.checkedAt,
    };
  }

  async function loadAudit(projectId) {
    return prisma.seoTechnicalSiteAudit.findUnique({ where: { seoProjectId: projectId } });
  }

  router.get("/technical/site-audit", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      const audit = await loadAudit(project.id);
      res.json({
        seoProjectId: project.id,
        websiteUrl: project.websiteUrl,
        checkedAt: audit?.checkedAt || null,
        robots: mapRobots(audit),
        sitemap: mapSitemap(audit),
        hostVariants: audit?.hostVariants || null,
        canonicalCounts: audit?.canonicalCounts || null,
      });
    } catch (err) {
      sendError(res, err, "site audit");
    }
  });

  router.get("/technical/robots", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      const audit = await loadAudit(project.id);
      res.json(mapRobots(audit) || { seoProjectId: project.id, state: "unknown", issues: [] });
    } catch (err) {
      sendError(res, err, "robots audit");
    }
  });

  router.get("/technical/sitemap", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      const audit = await loadAudit(project.id);
      res.json(mapSitemap(audit) || { seoProjectId: project.id, state: "unknown", counts: {}, files: [], issues: [] });
    } catch (err) {
      sendError(res, err, "sitemap audit");
    }
  });

  router.get("/technical/sitemap/urls", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      const q = req.query;
      const page = Math.max(1, toInt(q.page) || 1);
      const pageSize = Math.min(100, Math.max(1, toInt(q.pageSize) || 10));
      const where = { seoProjectId: project.id };
      if (q.state) {
        if (!SITEMAP_URL_STATES.includes(q.state)) throw httpError(400, "Invalid sitemap state filter", "INVALID_FILTER");
        where.state = q.state;
      }
      const search = typeof q.search === "string" ? q.search.trim().slice(0, 200) : "";
      if (search) {
        where.OR = [
          { loc: { contains: search, mode: "insensitive" } },
          { sitemapUrl: { contains: search, mode: "insensitive" } },
        ];
      }
      const [total, rows, stateRows] = await Promise.all([
        prisma.seoTechnicalSitemapUrl.count({ where }),
        prisma.seoTechnicalSitemapUrl.findMany({
          where,
          orderBy: [{ state: "asc" }, { loc: "asc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        prisma.seoTechnicalSitemapUrl.groupBy({
          by: ["state"],
          where: { seoProjectId: project.id },
          _count: { _all: true },
        }),
      ]);
      res.json({
        items: rows.map((r) => ({
          id: r.id,
          seoProjectId: r.seoProjectId,
          sitemapUrl: r.sitemapUrl,
          loc: r.loc,
          normalizedUrl: r.normalizedUrl,
          state: r.state,
          stateLabel: SITEMAP_STATE_LABELS[r.state] || r.state,
          httpStatus: r.httpStatus,
          finalUrl: r.finalUrl,
          detail: r.detail,
          inCrawl: r.inCrawl,
          occurrences: r.occurrences,
          lastmod: r.lastmod,
        })),
        total,
        page,
        pageSize,
        stateCounts: Object.fromEntries(stateRows.map((s) => [s.state, s._count._all])),
        stateLabels: SITEMAP_STATE_LABELS,
      });
    } catch (err) {
      sendError(res, err, "sitemap urls");
    }
  });

  // Orphan and weakly linked pages
  router.get("/technical/internal-links", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      const q = req.query;
      const kind = q.kind || "orphan";
      if (kind !== "orphan" && !LINK_KINDS[kind]) throw httpError(400, "Invalid internal link filter", "INVALID_FILTER");
      const page = Math.max(1, toInt(q.page) || 1);
      const pageSize = Math.min(100, Math.max(1, toInt(q.pageSize) || 10));
      const search = typeof q.search === "string" ? q.search.trim().slice(0, 200) : "";
      const pageBase = { seoProjectId: project.id, inLatestCrawl: true, urlType: "page" };
      const orphanBase = { seoProjectId: project.id, state: "not_crawled" };

      const [lastCompleted, orphanCount, ...linkCounts] = await Promise.all([
        prisma.seoTechnicalCrawl.findFirst({
          where: { seoProjectId: project.id, status: "completed" },
          orderBy: { id: "desc" },
          select: { id: true, limitReached: true, finishedAt: true },
        }),
        prisma.seoTechnicalSitemapUrl.count({ where: orphanBase }),
        ...Object.values(LINK_KINDS).map((code) => prisma.seoTechnicalUrl.count({ where: { ...pageBase, issueCodes: { has: code } } })),
      ]);
      const counts = { orphan: orphanCount };
      Object.keys(LINK_KINDS).forEach((k, i) => { counts[k] = linkCounts[i]; });

      let items;
      let total;
      if (kind === "orphan") {
        const where = search
          ? { ...orphanBase, OR: [{ loc: { contains: search, mode: "insensitive" } }, { sitemapUrl: { contains: search, mode: "insensitive" } }] }
          : orphanBase;
        const [count, rows] = await Promise.all([
          prisma.seoTechnicalSitemapUrl.count({ where }),
          prisma.seoTechnicalSitemapUrl.findMany({ where, orderBy: [{ loc: "asc" }, { id: "asc" }], skip: (page - 1) * pageSize, take: pageSize }),
        ]);
        total = count;
        items = rows.map((r) => ({
          id: r.id,
          seoProjectId: r.seoProjectId,
          kind,
          urlId: null,
          url: r.normalizedUrl || r.loc,
          httpStatus: r.httpStatus,
          inlinkCount: 0,
          outlinkCount: null,
          depth: null,
          detail: r.detail,
          source: r.sitemapUrl,
        }));
      } else {
        const where = { ...pageBase, issueCodes: { has: LINK_KINDS[kind] } };
        if (search) where.url = { contains: search, mode: "insensitive" };
        const [count, rows] = await Promise.all([
          prisma.seoTechnicalUrl.count({ where }),
          prisma.seoTechnicalUrl.findMany({
            where,
            orderBy: [{ url: "asc" }, { id: "asc" }],
            skip: (page - 1) * pageSize,
            take: pageSize,
            select: {
              id: true, seoProjectId: true, url: true, httpStatus: true, inlinkCount: true,
              inlinkSamples: true, internalLinks: true, depth: true,
            },
          }),
        ]);
        total = count;
        items = rows.map((r) => ({
          id: r.id,
          seoProjectId: r.seoProjectId,
          kind,
          urlId: r.id,
          url: r.url,
          httpStatus: r.httpStatus,
          inlinkCount: r.inlinkCount,
          outlinkCount: (r.internalLinks || []).filter((l) => l !== r.url).length,
          depth: r.depth,
          detail: r.inlinkSamples?.length ? `Linked from ${r.inlinkSamples.slice(0, 3).join(", ")}` : null,
          source: null,
        }));
      }
      res.json({
        items,
        total,
        page,
        pageSize,
        kind,
        counts,
        crawlLimitReached: Boolean(lastCompleted?.limitReached),
        lastCrawlId: lastCompleted?.id ?? null,
      });
    } catch (err) {
      sendError(res, err, "internal links");
    }
  });

  router.get("/technical/canonicals", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      const q = req.query;
      const page = Math.max(1, toInt(q.page) || 1);
      const pageSize = Math.min(100, Math.max(1, toInt(q.pageSize) || 10));
      const base = { seoProjectId: project.id, inLatestCrawl: true, urlType: "page" };
      const and = [];
      if (q.state) {
        if (!CANONICAL_STATES.includes(q.state)) throw httpError(400, "Invalid canonical filter", "INVALID_FILTER");
        if (q.state === "missing") and.push({ OR: [{ canonicalStatus: "missing" }, { canonicalStatus: null }] });
        else and.push({ canonicalStatus: q.state });
      }
      const search = typeof q.search === "string" ? q.search.trim().slice(0, 200) : "";
      if (search) {
        and.push({
          OR: [
            { url: { contains: search, mode: "insensitive" } },
            { canonicalTarget: { contains: search, mode: "insensitive" } },
          ],
        });
      }
      const where = and.length ? { ...base, AND: and } : { ...base };
      const [total, rows, stateRows] = await Promise.all([
        prisma.seoTechnicalUrl.count({ where }),
        prisma.seoTechnicalUrl.findMany({
          where,
          orderBy: [{ url: "asc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
          select: {
            id: true, seoProjectId: true, url: true, canonicalStatus: true, canonicalTarget: true,
            canonicalTargetState: true, canonicalUrls: true, httpStatus: true, statusClass: true,
            indexability: true, issueCount: true, topSeverity: true,
          },
        }),
        prisma.seoTechnicalUrl.groupBy({ by: ["canonicalStatus"], where: base, _count: { _all: true } }),
      ]);
      const stateCounts = {};
      for (const state of CANONICAL_STATES) stateCounts[state] = 0;
      for (const row of stateRows) {
        const key = row.canonicalStatus || "missing";
        stateCounts[key] = (stateCounts[key] || 0) + row._count._all;
      }
      res.json({
        items: rows.map((r) => ({
          ...r,
          canonicalStatus: r.canonicalStatus || "missing",
          stateLabel: CANONICAL_STATE_LABELS[r.canonicalStatus || "missing"] || r.canonicalStatus,
        })),
        total,
        page,
        pageSize,
        stateCounts,
        stateLabels: CANONICAL_STATE_LABELS,
        states: CANONICAL_STATES,
      });
    } catch (err) {
      sendError(res, err, "canonicals");
    }
  });

  router.post("/technical/site-audit", async (req, res) => {
    let project = null;
    let locked = false;
    try {
      project = await resolveProject(req, req.body || {});
      if (!project.websiteUrl) throw httpError(400, "This project has no website URL set", "MISSING_WEBSITE_URL");
      if (!normalizeUrl(project.websiteUrl)) throw httpError(400, "This project's website URL is invalid", "INVALID_WEBSITE_URL");
      if (lockedProjects.has(project.id)) throw httpError(409, "A technical crawl is already running for this project", "CRAWL_RUNNING");
      lockedProjects.add(project.id);
      locked = true;
      if (await findActive(project.id)) throw httpError(409, "A technical crawl is already running for this project", "CRAWL_RUNNING");

      const guard = createUrlGuard();
      try {
        await guard(new URL(normalizeUrl(project.websiteUrl)));
      } catch (err) {
        throw httpError(400, err.message, err.code || "INVALID_WEBSITE_URL");
      }
      const lastCompleted = await prisma.seoTechnicalCrawl.findFirst({
        where: { seoProjectId: project.id, status: "completed" },
        orderBy: { id: "desc" },
      });
      const rows = await prisma.seoTechnicalUrl.findMany({
        where: { seoProjectId: project.id, inLatestCrawl: true },
        select: {
          url: true, urlType: true, httpStatus: true, finalUrl: true, noindex: true,
          fetchError: true, inlinkCount: true, canonicalStatus: true,
        },
      });
      const audit = await runSiteAudit(project, {
        crawlId: lastCompleted?.id ?? null,
        primaryUrl: lastCompleted?.primaryUrl ?? null,
        rows,
        guard,
        crawlLimitReached: Boolean(lastCompleted?.limitReached),
      });
      res.json({
        seoProjectId: project.id,
        websiteUrl: project.websiteUrl,
        checkedAt: audit.checkedAt,
        robots: mapRobots(audit),
        sitemap: mapSitemap(audit),
        hostVariants: audit.hostVariants || null,
        canonicalCounts: audit.canonicalCounts || null,
      });
    } catch (err) {
      sendError(res, err, "refresh site audit");
    } finally {
      if (locked && project) lockedProjects.delete(project.id);
    }
  });
};
module.exports.helpers = { extraSitemapIssues, classifyHostVariant, hostVariantUrls, summarizeDerived };
