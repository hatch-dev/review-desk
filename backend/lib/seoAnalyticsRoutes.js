const { TECH_ISSUES } = require("./seoTechnicalAudit");

const ACTIVE_STATUSES = new Set(["queued", "running"]);
const STALE_CRAWL_MS = 10 * 60 * 1000;
const KEYWORD_FILTERS = ["all", "improving", "declining", "not_listed", "attention"];
const TECH_CATEGORIES = [...new Set(Object.values(TECH_ISSUES).map((r) => r.category))];
const SEVERITY_ORDER = { critical: 0, warning: 1, notice: 2 };
const MEANINGFUL_DROP = 5;
const TOP_POSITIONS = 10;

function toInt(value) {
  const n = typeof value === "number" ? value : parseInt(value, 10);
  return Number.isInteger(n) && n > 0 && String(n) === String(value).trim() ? n : null;
}

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function mapCrawlStatus(crawl, now = Date.now()) {
  if (!crawl) return null;
  const active = ACTIVE_STATUSES.has(crawl.status);
  const stale = active && crawl.updatedAt && now - new Date(crawl.updatedAt).getTime() > STALE_CRAWL_MS;
  return {
    id: crawl.id,
    status: stale ? "interrupted" : crawl.status,
    active: active && !stale,
    startedAt: crawl.startedAt,
    finishedAt: crawl.finishedAt || null,
    limitReached: Boolean(crawl.limitReached),
    errorMessage: crawl.errorMessage || null,
  };
}

// Latest rank per keyword
function summarizeKeywords(rows) {
  if (!rows.length) return { available: false };
  const latest = new Map();
  for (const r of rows) {
    const key = String(r.keyword || "").trim().toLowerCase();
    if (!key) continue;
    const prev = latest.get(key);
    const newer = !prev
      || new Date(r.createdAt) > new Date(prev.createdAt)
      || (+new Date(r.createdAt) === +new Date(prev.createdAt) && r.id > prev.id);
    if (newer) latest.set(key, r);
  }
  const current = [...latest.values()];
  if (!current.length) return { available: false };
  const ranked = current.filter((r) => r.rank != null && r.rank > 0);
  const lastCheckedAt = current.reduce((max, r) => (new Date(r.createdAt) > new Date(max) ? r.createdAt : max), current[0].createdAt);
  return {
    available: true,
    trackedKeywords: current.length,
    totalChecks: rows.length,
    rankedKeywords: ranked.length,
    notRanked: current.length - ranked.length,
    top3: ranked.filter((r) => r.rank <= 3).length,
    top10: ranked.filter((r) => r.rank <= 10).length,
    averagePosition: ranked.length ? Math.round((ranked.reduce((s, r) => s + r.rank, 0) / ranked.length) * 10) / 10 : null,
    lastCheckedAt,
  };
}

function validRank(value) {
  return Number.isInteger(value) && value > 0 ? value : null;
}

function compareChecks(a, b) {
  return (new Date(a.createdAt) - new Date(b.createdAt)) || (a.id - b.id);
}

function positionBand(rank) {
  if (rank == null) return "not_listed";
  if (rank <= 3) return "top3";
  if (rank <= 10) return "top10";
  if (rank <= 20) return "top20";
  return "beyond20";
}

function classifyChange(currentRank, previousRank, hasPrevious) {
  if (!hasPrevious) return "new";
  if (currentRank == null && previousRank == null) return "unchanged";
  if (currentRank == null) return "declined";
  if (previousRank == null) return "improved";
  if (currentRank < previousRank) return "improved";
  if (currentRank > previousRank) return "declined";
  return "unchanged";
}

// Latest vs previous check per keyword
function buildKeywordPerformance(rows) {
  const groups = new Map();
  for (const r of rows) {
    const key = String(r.keyword || "").trim().toLowerCase();
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }

  const list = [];
  for (const history of groups.values()) {
    const sorted = [...history].sort(compareChecks);
    const current = sorted[sorted.length - 1];
    const hasPrevious = sorted.length >= 2;
    const previous = hasPrevious ? sorted[sorted.length - 2] : null;
    const currentRank = validRank(current.rank);
    const previousRank = previous ? validRank(previous.rank) : null;
    const change = classifyChange(currentRank, previousRank, hasPrevious);
    const positionChange = change !== "new" && currentRank != null && previousRank != null ? previousRank - currentRank : null;

    const reasons = [];
    if (currentRank != null && currentRank > TOP_POSITIONS) reasons.push("beyond_top_10");
    if (positionChange != null && positionChange <= -MEANINGFUL_DROP) reasons.push("dropped_positions");
    if (change === "declined" && currentRank == null) reasons.push("dropped_out");

    list.push({
      keyword: String(current.keyword).trim(),
      currentRank,
      previousRank,
      hasPrevious,
      change,
      positionChange,
      band: positionBand(currentRank),
      needsAttention: reasons.length > 0,
      attentionReasons: reasons,
      checks: sorted.length,
      url: current.url || null,
      lastCheckedAt: current.createdAt,
      previousCheckedAt: previous ? previous.createdAt : null,
    });
  }

  list.sort((a, b) => {
    if (a.currentRank == null && b.currentRank == null) return a.keyword.localeCompare(b.keyword);
    if (a.currentRank == null) return 1;
    if (b.currentRank == null) return -1;
    return (a.currentRank - b.currentRank) || a.keyword.localeCompare(b.keyword);
  });

  if (!list.length) return { available: false, summary: null, keywords: [] };
  const lastCheckedAt = list.reduce((max, k) => (new Date(k.lastCheckedAt) > new Date(max) ? k.lastCheckedAt : max), list[0].lastCheckedAt);
  const count = (fn) => list.filter(fn).length;
  return {
    available: true,
    summary: {
      trackedKeywords: list.length,
      latestRecords: list.length,
      totalChecks: rows.length,
      rankedKeywords: count((k) => k.currentRank != null),
      improving: count((k) => k.change === "improved"),
      declining: count((k) => k.change === "declined"),
      unchanged: count((k) => k.change === "unchanged"),
      noPreviousCheck: count((k) => k.change === "new"),
      notListed: count((k) => k.currentRank == null),
      needsAttention: count((k) => k.needsAttention),
      lastCheckedAt,
    },
    keywords: list,
  };
}

function filterKeywords(list, filter) {
  if (filter === "improving") return list.filter((k) => k.change === "improved");
  if (filter === "declining") return list.filter((k) => k.change === "declined");
  if (filter === "not_listed") return list.filter((k) => k.currentRank == null);
  if (filter === "attention") return list.filter((k) => k.needsAttention);
  return list;
}

function buildIssueBreakdown(rows, category) {
  const totals = { total: 0, critical: 0, warning: 0, notice: 0 };
  const byCategory = new Map();
  const types = [];
  for (const r of rows) {
    const n = r._count._all;
    totals.total += n;
    if (totals[r.severity] !== undefined) totals[r.severity] += n;
    if (!byCategory.has(r.category)) byCategory.set(r.category, { category: r.category, total: 0, critical: 0, warning: 0, notice: 0 });
    const c = byCategory.get(r.category);
    c.total += n;
    if (c[r.severity] !== undefined) c[r.severity] += n;
    if (!category || r.category === category) {
      types.push({ code: r.code, title: TECH_ISSUES[r.code]?.title || r.code, category: r.category, severity: r.severity, count: n });
    }
  }
  types.sort((a, b) => ((SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3)) || (b.count - a.count) || a.code.localeCompare(b.code));
  const selection = { category: category || null, total: 0, critical: 0, warning: 0, notice: 0 };
  for (const t of types) {
    selection.total += t.count;
    if (selection[t.severity] !== undefined) selection[t.severity] += t.count;
  }
  const categories = [...byCategory.values()].sort((a, b) => (b.total - a.total) || a.category.localeCompare(b.category));
  return { totals, categories, selection, types };
}

function summarizeBacklinks(snapshot, snapshotCount, listedRows) {
  if (!snapshot) return { available: false };
  return {
    available: true,
    totalBacklinks: snapshot.totalBacklinks ?? null,
    referringDomains: snapshot.totalReferringDomains ?? null,
    listedDomains: listedRows,
    authorityScore: snapshot.authorityScore ?? null,
    snapshots: snapshotCount,
    fetchedAt: snapshot.fetchedAt,
  };
}

module.exports = function registerSeoAnalyticsRoutes(router, { prisma, getSeoScopedProject }) {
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

  async function keywordSection(projectId) {
    const rows = await prisma.seoKeyword.findMany({
      where: { seoProjectId: projectId },
      select: { id: true, keyword: true, rank: true, createdAt: true },
    });
    return summarizeKeywords(rows);
  }

  async function backlinkSection(projectId) {
    const [snapshot, snapshotCount] = await Promise.all([
      prisma.seoBacklinkSnapshot.findFirst({ where: { seoProjectId: projectId }, orderBy: { id: "desc" } }),
      prisma.seoBacklinkSnapshot.count({ where: { seoProjectId: projectId } }),
    ]);
    if (!snapshot) return { available: false };
    const listed = await prisma.seoBacklink.count({ where: { seoProjectId: projectId, snapshotId: snapshot.id } });
    return summarizeBacklinks(snapshot, snapshotCount, listed);
  }

  async function contentSection(projectId) {
    const [latestCrawl, lastCompleted] = await Promise.all([
      prisma.seoContentCrawl.findFirst({ where: { seoProjectId: projectId }, orderBy: { id: "desc" } }),
      prisma.seoContentCrawl.findFirst({ where: { seoProjectId: projectId, status: "completed" }, orderBy: { id: "desc" } }),
    ]);
    const base = { seoProjectId: projectId, inLatestCrawl: true, kind: "content" };
    const [pages, withIssues, avg] = await Promise.all([
      prisma.seoContentPage.count({ where: base }),
      prisma.seoContentPage.count({ where: { ...base, issueCount: { gt: 0 } } }),
      prisma.seoContentPage.aggregate({ where: { ...base, score: { not: null } }, _avg: { score: true }, _count: { score: true } }),
    ]);
    const available = Boolean(lastCompleted) || pages > 0;
    return {
      available,
      latestCrawl: mapCrawlStatus(latestCrawl),
      lastCompletedAt: lastCompleted?.finishedAt || null,
      ...(available ? {
        contentPages: pages,
        pagesWithIssues: withIssues,
        averageScore: avg._count.score ? Math.round(avg._avg.score) : null,
        scoredPages: avg._count.score,
      } : {}),
    };
  }

  async function technicalSection(projectId) {
    const [latestCrawl, lastCompleted] = await Promise.all([
      prisma.seoTechnicalCrawl.findFirst({ where: { seoProjectId: projectId }, orderBy: { id: "desc" } }),
      prisma.seoTechnicalCrawl.findFirst({ where: { seoProjectId: projectId, status: "completed" }, orderBy: { id: "desc" } }),
    ]);
    const latest = { seoProjectId: projectId, inLatestCrawl: true };
    const [urls, pages, indexable, severityRows] = await Promise.all([
      prisma.seoTechnicalUrl.count({ where: latest }),
      prisma.seoTechnicalUrl.count({ where: { ...latest, urlType: "page" } }),
      prisma.seoTechnicalUrl.count({ where: { ...latest, urlType: "page", indexability: "indexable" } }),
      prisma.seoTechnicalIssue.groupBy({ by: ["severity"], where: { seoProjectId: projectId }, _count: { _all: true } }),
    ]);
    const available = Boolean(lastCompleted) || urls > 0;
    const sev = Object.fromEntries(severityRows.map((r) => [r.severity, r._count._all]));
    return {
      available,
      latestCrawl: mapCrawlStatus(latestCrawl),
      lastCompletedAt: lastCompleted?.finishedAt || null,
      ...(available ? {
        urlsDiscovered: urls,
        crawlablePages: pages,
        indexablePages: indexable,
        issues: {
          total: (sev.critical || 0) + (sev.warning || 0) + (sev.notice || 0),
          critical: sev.critical || 0,
          warning: sev.warning || 0,
          notice: sev.notice || 0,
        },
      } : {}),
    };
  }

  function sendError(res, err, label) {
    if (err.status) return res.status(err.status).json({ error: err.message, code: err.code || null });
    console.error(`[seo-analytics] ${label}:`, err);
    return res.status(500).json({ error: "Server error", code: "SERVER_ERROR" });
  }

  function projectInfo(project) {
    return {
      id: project.id,
      name: project.name,
      websiteUrl: project.websiteUrl,
      location: project.location,
      clientId: project.clientId,
    };
  }

  async function technicalPerformance(projectId, category) {
    const [latestCrawl, lastCompleted] = await Promise.all([
      prisma.seoTechnicalCrawl.findFirst({ where: { seoProjectId: projectId }, orderBy: { id: "desc" } }),
      prisma.seoTechnicalCrawl.findFirst({ where: { seoProjectId: projectId, status: "completed" }, orderBy: { id: "desc" } }),
    ]);
    const latest = { seoProjectId: projectId, inLatestCrawl: true };
    const [typeRows, indexRows, issueRows] = await Promise.all([
      prisma.seoTechnicalUrl.groupBy({ by: ["urlType"], where: latest, _count: { _all: true } }),
      prisma.seoTechnicalUrl.groupBy({ by: ["indexability"], where: { ...latest, urlType: "page" }, _count: { _all: true } }),
      prisma.seoTechnicalIssue.groupBy({ by: ["category", "severity", "code"], where: { seoProjectId: projectId }, _count: { _all: true } }),
    ]);
    const byType = Object.fromEntries(typeRows.map((r) => [r.urlType, r._count._all]));
    const byIndex = Object.fromEntries(indexRows.map((r) => [r.indexability, r._count._all]));
    const discovered = typeRows.reduce((sum, r) => sum + r._count._all, 0);
    const available = Boolean(lastCompleted) || discovered > 0;
    const base = {
      available,
      category: category || null,
      knownCategories: TECH_CATEGORIES,
      latestCrawl: mapCrawlStatus(latestCrawl),
      lastCompletedAt: lastCompleted?.finishedAt || null,
    };
    if (!available) return base;
    const breakdown = buildIssueBreakdown(issueRows, category);
    return {
      ...base,
      metrics: {
        urlsDiscovered: discovered,
        crawlablePages: byType.page || 0,
        indexablePages: byIndex.indexable || 0,
        nonIndexablePages: byIndex.not_indexable || 0,
        unknownIndexability: byIndex.unknown || 0,
        redirects: byType.redirect || 0,
        brokenUrls: byType.client_error || 0,
        serverErrors: byType.server_error || 0,
        failedUrls: byType.failed || 0,
        blockedUrls: byType.blocked || 0,
      },
      issues: breakdown.totals,
      categoryBreakdown: breakdown.categories,
      selection: breakdown.selection,
      issueTypes: breakdown.types,
    };
  }

  router.get("/analytics/keywords", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      const filter = req.query.filter ? String(req.query.filter) : "all";
      if (!KEYWORD_FILTERS.includes(filter)) throw httpError(400, "Invalid keyword filter", "INVALID_FILTER");
      const rows = await prisma.seoKeyword.findMany({
        where: { seoProjectId: project.id },
        select: { id: true, keyword: true, rank: true, url: true, createdAt: true },
      });
      const performance = buildKeywordPerformance(rows);
      const items = filterKeywords(performance.keywords, filter);
      res.json({
        project: projectInfo(project),
        generatedAt: new Date().toISOString(),
        available: performance.available,
        filter,
        summary: performance.summary,
        total: items.length,
        keywords: items,
      });
    } catch (err) {
      sendError(res, err, "keywords");
    }
  });

  router.get("/analytics/technical", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      const category = req.query.category ? String(req.query.category) : "";
      if (category && !TECH_CATEGORIES.includes(category)) throw httpError(400, "Invalid category filter", "INVALID_CATEGORY");
      const technical = await technicalPerformance(project.id, category);
      res.json({ project: projectInfo(project), generatedAt: new Date().toISOString(), ...technical });
    } catch (err) {
      sendError(res, err, "technical");
    }
  });

  router.get("/analytics/overview", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      const [keywords, backlinks, content, technical] = await Promise.all([
        keywordSection(project.id),
        backlinkSection(project.id),
        contentSection(project.id),
        technicalSection(project.id),
      ]);
      res.json({
        project: {
          id: project.id,
          name: project.name,
          websiteUrl: project.websiteUrl,
          location: project.location,
          clientId: project.clientId,
        },
        generatedAt: new Date().toISOString(),
        keywords,
        backlinks,
        content,
        technical,
      });
    } catch (err) {
      if (err.status) return res.status(err.status).json({ error: err.message, code: err.code || null });
      console.error("[seo-analytics] overview:", err);
      res.status(500).json({ error: "Server error", code: "SERVER_ERROR" });
    }
  });
};

module.exports.helpers = {
  summarizeKeywords,
  summarizeBacklinks,
  mapCrawlStatus,
  toInt,
  buildKeywordPerformance,
  filterKeywords,
  buildIssueBreakdown,
  KEYWORD_FILTERS,
  TECH_CATEGORIES,
};
