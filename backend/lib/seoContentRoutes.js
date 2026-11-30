const { CRAWL_LIMITS, crawlWebsite, crawlSinglePage, normalizeUrl, createUrlGuard } = require("./seoContentCrawler");
const { AUDIT_RULES, SCORE_METHOD, auditPage, computeDuplicates } = require("./seoContentAudit");

const PAGE_STATUSES = ["Not Reviewed", "Needs Optimization", "In Progress", "Optimized", "Published", "Needs Refresh"];
const ACTIVE_CRAWL_STATUSES = ["queued", "running"];
const STALE_CRAWL_MS = 10 * 60 * 1000;
const HEARTBEAT_MS = 30 * 1000;
const PROGRESS_WRITE_MS = 2000;
const MAX_ACTIVE_CRAWLS = Math.max(1, parseInt(process.env.SEO_CONTENT_MAX_ACTIVE_CRAWLS, 10) || 2);
const SAVE_CHUNK = 20;
const SEVERITY_ORDER = { critical: 3, warning: 2, notice: 1 };
const SORT_FIELDS = {
  url: "url",
  score: "score",
  wordCount: "wordCount",
  issues: "issueCount",
  lastCrawled: "lastCrawledAt",
  title: "title",
  httpStatus: "httpStatus",
};
const PAGE_KINDS = { content: ["content"], redirect: ["redirect"], error: ["error"], issues: ["redirect", "error"] };
const NON_NULL_SORT = new Set(["url", "issueCount"]);
const NON_CONTENT_SORT = new Set(["url", "lastCrawledAt", "httpStatus"]);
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

function sendError(res, err, logLabel) {
  if (err.status) return res.status(err.status).json({ error: err.message, code: err.code || null });
  console.error(`[seo-content] ${logLabel}:`, err);
  return res.status(500).json({ error: "Server error", code: "SERVER_ERROR" });
}

function mapCrawl(c) {
  if (!c) return null;
  return {
    id: c.id,
    seoProjectId: c.seoProjectId,
    status: c.status,
    startUrl: c.startUrl,
    maxPages: c.maxPages,
    pagesDiscovered: c.pagesDiscovered,
    pagesCrawled: c.pagesCrawled,
    pagesSaved: c.pagesSaved,
    pagesFailed: c.pagesFailed,
    limitReached: c.limitReached,
    skippedRobots: c.skippedRobots,
    pagesContent: c.pagesContent ?? null,
    pagesRedirect: c.pagesRedirect ?? null,
    pagesError: c.pagesError ?? null,
    pagesNonHtml: c.pagesNonHtml ?? null,
    errorMessage: c.errorMessage || null,
    startedAt: c.startedAt,
    finishedAt: c.finishedAt,
    updatedAt: c.updatedAt,
  };
}

function topSeverity(issues) {
  let best = null;
  for (const i of Array.isArray(issues) ? issues : []) {
    if (!best || (SEVERITY_ORDER[i.severity] || 0) > (SEVERITY_ORDER[best] || 0)) best = i.severity;
  }
  return best;
}

function mapPageRow(p) {
  return {
    id: p.id,
    seoProjectId: p.seoProjectId,
    url: p.url,
    kind: p.kind,
    finalUrl: p.finalUrl,
    httpStatus: p.httpStatus,
    finalStatus: p.finalStatus,
    errorReason: p.errorReason,
    isRedirect: p.isRedirect,
    fetchError: p.fetchError,
    title: p.title,
    h1: p.h1?.[0] ?? null,
    h1Count: p.h1?.length ?? 0,
    wordCount: p.wordCount,
    score: p.score,
    issueCount: p.issueCount,
    issueCodes: p.issueCodes,
    topSeverity: topSeverity(p.issues),
    status: p.status,
    inLatestCrawl: p.inLatestCrawl,
    lastCrawledAt: p.lastCrawledAt,
  };
}

function mapPageDetail(p, snapshots) {
  return {
    ...mapPageRow(p),
    contentType: p.contentType,
    isHtml: p.isHtml,
    redirectChain: p.redirectChain || [],
    responseTimeMs: p.responseTimeMs,
    depth: p.depth,
    hasExtraction: p.hasExtraction,
    truncated: p.truncated,
    metaDescription: p.metaDescription,
    metaRobots: p.metaRobots,
    canonicalUrl: p.canonicalUrl,
    h1List: p.h1,
    h2List: p.h2,
    h3List: p.h3,
    mainContent: p.mainContent,
    contentSource: p.contentSource,
    internalLinks: p.internalLinks,
    externalLinks: p.externalLinks,
    internalLinkCount: p.internalLinkCount,
    externalLinkCount: p.externalLinkCount,
    brokenInternalLinks: p.brokenInternalLinks || [],
    imageCount: p.imageCount,
    imagesMissingAlt: p.imagesMissingAlt,
    issues: p.issues || [],
    firstSeenAt: p.firstSeenAt,
    history: snapshots.map((s, i) => ({
      id: s.id,
      crawlId: s.crawlId,
      kind: s.kind,
      httpStatus: s.httpStatus,
      title: s.title,
      metaDescription: s.metaDescription,
      h1: s.h1,
      wordCount: s.wordCount,
      score: s.score,
      issueCount: s.issueCount,
      issueCodes: s.issueCodes,
      contentChanged: snapshots[i + 1] ? s.contentHash !== snapshots[i + 1].contentHash : null,
      crawledAt: s.crawledAt,
    })),
    scoreMethod: SCORE_METHOD,
  };
}

// Crawl result to DB fields
function toRecord(page) {
  const x = page.extracted;
  const isContent = page.kind === "content";
  return {
    url: page.url,
    kind: page.kind,
    finalUrl: page.finalUrl,
    httpStatus: page.httpStatus,
    finalStatus: page.finalStatus ?? null,
    errorReason: isContent ? null : page.errorReason || null,
    contentType: page.contentType,
    isHtml: page.isHtml !== false,
    isRedirect: Boolean(page.isRedirect),
    redirectChain: page.redirectChain || [],
    fetchError: page.fetchError || null,
    responseTimeMs: page.responseTimeMs,
    depth: page.depth,
    hasExtraction: Boolean(x && isContent),
    truncated: Boolean(page.truncated),
    title: x ? x.title : null,
    metaDescription: x ? x.metaDescription : null,
    metaRobots: x ? x.metaRobots : null,
    canonicalUrl: x ? x.canonicalUrl : null,
    h1: x ? x.h1 : [],
    h2: x ? x.h2 : [],
    h3: x ? x.h3 : [],
    mainContent: x ? x.mainContent : null,
    contentSource: x ? x.contentSource : null,
    wordCount: x ? x.wordCount : null,
    contentHash: x ? x.contentHash : null,
    simhash: x ? x.simhash : null,
    internalLinks: x ? x.internalLinks : [],
    externalLinks: x ? x.externalLinks : [],
    internalLinkCount: x ? x.internalLinks.length : 0,
    externalLinkCount: x ? x.externalLinks.length : 0,
    imageCount: x ? x.imageCount : null,
    imagesMissingAlt: x ? x.imagesMissingAlt : null,
  };
}

function applyAudit(record, audit) {
  record.issues = audit.issues;
  record.issueCodes = [...new Set(audit.issues.map((i) => i.code))];
  record.issueCount = audit.issues.length;
  record.score = audit.score;
  record.brokenInternalLinks = audit.brokenInternalLinks;
  return record;
}

function countKinds(records) {
  const counts = { content: 0, redirect: 0, error: 0 };
  for (const r of records) counts[r.kind] = (counts[r.kind] || 0) + 1;
  return counts;
}

function snapshotData(r) {
  return {
    kind: r.kind,
    httpStatus: r.httpStatus,
    title: r.title,
    metaDescription: r.metaDescription,
    h1: r.h1?.[0] ?? null,
    wordCount: r.wordCount,
    score: r.score,
    issueCount: r.issueCount,
    issueCodes: r.issueCodes,
    contentHash: r.contentHash,
  };
}

module.exports = function registerSeoContentRoutes(router, { prisma, getSeoScopedProject }) {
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

  // Page lookup with project isolation
  async function resolvePage(req, source) {
    const pageId = toInt(req.params.pageId);
    if (!pageId) throw httpError(404, "Page not found", "PAGE_NOT_FOUND");
    const page = await prisma.seoContentPage.findUnique({ where: { id: pageId } });
    if (!page) throw httpError(404, "Page not found", "PAGE_NOT_FOUND");
    const expectedProjectId = source.seoProjectId !== undefined && source.seoProjectId !== "" ? toInt(source.seoProjectId) : null;
    if (expectedProjectId !== null && expectedProjectId !== page.seoProjectId) {
      throw httpError(404, "Page not found", "PAGE_NOT_FOUND");
    }
    const project = await resolveProject(req, { seoProjectId: page.seoProjectId, clientId: source.clientId });
    return { page, project };
  }

  async function expireStaleCrawls(seoProjectId) {
    const cutoff = new Date(Date.now() - STALE_CRAWL_MS);
    const stale = await prisma.seoContentCrawl.findMany({
      where: { seoProjectId, status: { in: ACTIVE_CRAWL_STATUSES }, updatedAt: { lt: cutoff } },
      select: { id: true },
    });
    const ids = stale.map((s) => s.id).filter((id) => !activeCrawls.has(id));
    if (!ids.length) return;
    await prisma.seoContentCrawl.updateMany({
      where: { id: { in: ids } },
      data: { status: "failed", errorMessage: "Crawl was interrupted before it finished.", finishedAt: new Date() },
    });
  }

  async function findActiveCrawl(seoProjectId) {
    await expireStaleCrawls(seoProjectId);
    return prisma.seoContentCrawl.findFirst({
      where: { seoProjectId, status: { in: ACTIVE_CRAWL_STATUSES } },
      orderBy: { id: "desc" },
    });
  }

  function statusMapFromRecords(records) {
    const map = new Map();
    for (const r of records) {
      const status = r.kind === "error" ? r.finalStatus : r.finalStatus ?? r.httpStatus;
      map.set(r.url, { status, error: status == null ? r.errorReason || r.fetchError || "No response" : null });
    }
    return map;
  }

  // Re-audit stored latest-crawl pages
  async function reauditProject(seoProjectId, changedPageId = null) {
    const pages = await prisma.seoContentPage.findMany({
      where: { seoProjectId, inLatestCrawl: true },
      select: {
        id: true, url: true, kind: true, finalUrl: true, httpStatus: true, finalStatus: true,
        errorReason: true, contentType: true, isHtml: true,
        isRedirect: true, fetchError: true, hasExtraction: true, truncated: true, title: true,
        metaDescription: true, canonicalUrl: true, h1: true, wordCount: true, contentHash: true,
        simhash: true, internalLinks: true, imageCount: true, imagesMissingAlt: true,
        issues: true, score: true, brokenInternalLinks: true,
      },
    });
    const statusByUrl = statusMapFromRecords(pages);
    const duplicates = computeDuplicates(pages);
    const updates = [];
    for (const p of pages) {
      const audit = auditPage(p, { statusByUrl, duplicates });
      const next = applyAudit({}, audit);
      const changed = p.id === changedPageId
        || p.score !== next.score
        || JSON.stringify(p.issues || []) !== JSON.stringify(next.issues)
        || JSON.stringify(p.brokenInternalLinks || []) !== JSON.stringify(next.brokenInternalLinks);
      if (changed) updates.push({ id: p.id, data: next });
    }
    for (let i = 0; i < updates.length; i += SAVE_CHUNK) {
      await prisma.$transaction(
        updates.slice(i, i + SAVE_CHUNK).map((u) => prisma.seoContentPage.update({ where: { id: u.id }, data: u.data }))
      );
    }
    return pages.length;
  }

  async function saveCrawlResult(project, crawl, result, touch) {
    const records = result.pages.filter((p) => !p.skip).map(toRecord);
    const statusByUrl = new Map();
    for (const [url, v] of result.statusByUrl) statusByUrl.set(url, { status: v.status, error: v.error });
    const duplicates = computeDuplicates(records);
    const now = new Date();
    for (const r of records) applyAudit(r, auditPage(r, { statusByUrl, duplicates }));

    const seen = new Set();
    const unique = records.filter((r) => (seen.has(r.url) ? false : seen.add(r.url)));

    let saved = 0;
    for (let i = 0; i < unique.length; i += SAVE_CHUNK) {
      const chunk = unique.slice(i, i + SAVE_CHUNK);
      const rows = await prisma.$transaction(chunk.map((r) => {
        const data = { ...r, lastCrawlId: crawl.id, lastCrawledAt: now, inLatestCrawl: true };
        return prisma.seoContentPage.upsert({
          where: { seoProjectId_url: { seoProjectId: project.id, url: r.url } },
          create: { ...data, seoProjectId: project.id },
          update: data,
          select: { id: true, url: true },
        });
      }));
      const byUrl = new Map(chunk.map((r) => [r.url, r]));
      await prisma.seoContentPageSnapshot.createMany({
        data: rows.map((row) => {
          const r = byUrl.get(row.url);
          return {
            ...snapshotData(r),
            seoProjectId: project.id,
            pageId: row.id,
            crawlId: crawl.id,
            crawledAt: now,
          };
        }),
      });
      saved += rows.length;
      await touch({ pagesSaved: saved });
    }

    await prisma.seoContentPage.updateMany({
      where: { seoProjectId: project.id, OR: [{ lastCrawlId: { not: crawl.id } }, { lastCrawlId: null }] },
      data: { inLatestCrawl: false },
    });

    return { saved, counts: countKinds(unique) };
  }

  async function runCrawl(project, crawl) {
    const state = { discovered: 1, crawled: 0, lastWrite: 0, writing: Promise.resolve() };
    const write = (data) => {
      state.writing = state.writing
        .then(() => prisma.seoContentCrawl.update({ where: { id: crawl.id }, data }))
        .catch((err) => console.error("[seo-content] progress write failed:", err.message));
      return state.writing;
    };
    const heartbeat = setInterval(() => {
      write({ pagesDiscovered: state.discovered, pagesCrawled: state.crawled });
    }, HEARTBEAT_MS);

    try {
      const result = await crawlWebsite(project.websiteUrl, {
        onProgress: ({ discovered, crawled }) => {
          state.discovered = discovered;
          state.crawled = crawled;
          if (Date.now() - state.lastWrite < PROGRESS_WRITE_MS) return;
          state.lastWrite = Date.now();
          write({ pagesDiscovered: discovered, pagesCrawled: crawled });
        },
      });
      await state.writing;
      await write({
        pagesDiscovered: state.discovered,
        pagesCrawled: result.fetched,
        limitReached: result.limitReached,
        skippedRobots: result.skipped.robots,
        pagesNonHtml: result.skipped.nonHtml,
      });
      const { saved, counts } = await saveCrawlResult(project, crawl, result, (data) => write(data));
      await state.writing;
      await prisma.seoContentCrawl.update({
        where: { id: crawl.id },
        data: {
          status: "completed",
          pagesSaved: saved,
          pagesFailed: counts.error,
          pagesContent: counts.content,
          pagesRedirect: counts.redirect,
          pagesError: counts.error,
          finishedAt: new Date(),
        },
      });
      console.log("[seo-content] crawl done", JSON.stringify({
        seoProjectId: project.id, crawlId: crawl.id, fetched: result.fetched, saved, ...counts,
        nonHtml: result.skipped.nonHtml,
        limitReached: result.limitReached, durationMs: result.durationMs,
      }));
    } catch (err) {
      const safe = SAFE_ERROR_CODES.has(err.code);
      if (!safe) console.error("[seo-content] crawl failed:", err);
      await state.writing;
      await prisma.seoContentCrawl.update({
        where: { id: crawl.id },
        data: {
          status: "failed",
          errorMessage: safe ? err.message : "Crawl failed unexpectedly. Please try again.",
          finishedAt: new Date(),
        },
      }).catch((e) => console.error("[seo-content] could not mark crawl failed:", e.message));
    } finally {
      clearInterval(heartbeat);
      activeCrawls.delete(crawl.id);
      lockedProjects.delete(project.id);
    }
  }

  router.get("/content/summary", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      const [activeCrawl, latestCrawl] = await Promise.all([
        findActiveCrawl(project.id),
        prisma.seoContentCrawl.findFirst({ where: { seoProjectId: project.id }, orderBy: { id: "desc" } }),
      ]);
      const latest = { seoProjectId: project.id, inLatestCrawl: true };
      const base = { ...latest, kind: "content" };
      const [contentPages, redirects, errors, withIssues, avg, thin, noTitle, noMeta, noH1, missingCount, codeRows, statusRows] = await Promise.all([
        prisma.seoContentPage.count({ where: base }),
        prisma.seoContentPage.count({ where: { ...latest, kind: "redirect" } }),
        prisma.seoContentPage.count({ where: { ...latest, kind: "error" } }),
        prisma.seoContentPage.count({ where: { ...base, issueCount: { gt: 0 } } }),
        prisma.seoContentPage.aggregate({ where: { ...base, score: { not: null } }, _avg: { score: true }, _count: { score: true } }),
        prisma.seoContentPage.count({ where: { ...base, issueCodes: { has: "THIN_CONTENT" } } }),
        prisma.seoContentPage.count({ where: { ...base, issueCodes: { has: "TITLE_MISSING" } } }),
        prisma.seoContentPage.count({ where: { ...base, issueCodes: { has: "META_MISSING" } } }),
        prisma.seoContentPage.count({ where: { ...base, issueCodes: { has: "H1_MISSING" } } }),
        prisma.seoContentPage.count({ where: { seoProjectId: project.id, kind: "content", inLatestCrawl: false } }),
        prisma.$queryRaw`SELECT code, COUNT(*)::int AS count FROM "seo_content_pages", unnest("issue_codes") AS code WHERE "seo_project_id" = ${project.id} AND "in_latest_crawl" = true AND "kind" = 'content' GROUP BY code`,
        prisma.seoContentPage.groupBy({ by: ["status"], where: base, _count: { _all: true } }),
      ]);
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
        metrics: {
          contentPages,
          redirects,
          errors,
          pagesWithIssues: withIssues,
          averageScore: avg._count.score ? Math.round(avg._avg.score) : null,
          scoredPages: avg._count.score,
          thinContent: thin,
          missingTitle: noTitle,
          missingMeta: noMeta,
          missingH1: noH1,
          pagesNotInLatestCrawl: missingCount,
        },
        issueCounts: Object.fromEntries(codeRows.map((r) => [r.code, Number(r.count)])),
        statusCounts: Object.fromEntries(statusRows.map((r) => [r.status, r._count._all])),
        issueTypes: Object.entries(AUDIT_RULES).map(([code, r]) => ({ code, title: r.title, severity: r.severity })),
        statuses: PAGE_STATUSES,
        limits: { maxPages: CRAWL_LIMITS.maxPages },
        scoreMethod: SCORE_METHOD,
      });
    } catch (err) {
      sendError(res, err, "summary");
    }
  });

  router.post("/content/crawls", async (req, res) => {
    let locked = false;
    let project = null;
    try {
      project = await resolveProject(req, req.body || {});
      if (!project.websiteUrl) throw httpError(400, "This project has no website URL set", "MISSING_WEBSITE_URL");
      const startUrl = normalizeUrl(project.websiteUrl);
      if (!startUrl) throw httpError(400, "This project's website URL is invalid", "INVALID_WEBSITE_URL");

      if (lockedProjects.has(project.id)) throw httpError(409, "A crawl is already running for this project", "CRAWL_RUNNING");
      lockedProjects.add(project.id);
      locked = true;

      const running = await findActiveCrawl(project.id);
      if (running) throw httpError(409, "A crawl is already running for this project", "CRAWL_RUNNING");
      if (activeCrawls.size >= MAX_ACTIVE_CRAWLS) {
        throw httpError(429, "The crawler is busy with other projects. Please try again in a few minutes.", "CRAWLER_BUSY");
      }

      try {
        await createUrlGuard()(new URL(startUrl));
      } catch (err) {
        throw httpError(400, err.message, err.code || "INVALID_WEBSITE_URL");
      }

      const crawl = await prisma.seoContentCrawl.create({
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
      console.log("[seo-content] crawl start", JSON.stringify({ seoProjectId: project.id, crawlId: crawl.id, startUrl }));
      setImmediate(() => { runCrawl(project, crawl); });
      res.status(202).json(mapCrawl(crawl));
    } catch (err) {
      if (locked && project) lockedProjects.delete(project.id);
      sendError(res, err, "start crawl");
    }
  });

  router.get("/content/crawls", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      await expireStaleCrawls(project.id);
      const crawls = await prisma.seoContentCrawl.findMany({
        where: { seoProjectId: project.id },
        orderBy: { id: "desc" },
        take: 20,
      });
      res.json(crawls.map(mapCrawl));
    } catch (err) {
      sendError(res, err, "crawl history");
    }
  });

  router.get("/content/crawls/latest", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      await expireStaleCrawls(project.id);
      const crawl = await prisma.seoContentCrawl.findFirst({
        where: { seoProjectId: project.id },
        orderBy: { id: "desc" },
      });
      res.json(mapCrawl(crawl));
    } catch (err) {
      sendError(res, err, "latest crawl");
    }
  });

  router.get("/content/crawls/:crawlId", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      const crawlId = toInt(req.params.crawlId);
      if (!crawlId) throw httpError(404, "Crawl not found", "CRAWL_NOT_FOUND");
      await expireStaleCrawls(project.id);
      const crawl = await prisma.seoContentCrawl.findFirst({ where: { id: crawlId, seoProjectId: project.id } });
      if (!crawl) throw httpError(404, "Crawl not found", "CRAWL_NOT_FOUND");
      res.json(mapCrawl(crawl));
    } catch (err) {
      sendError(res, err, "crawl status");
    }
  });

  router.get("/content/pages", async (req, res) => {
    try {
      const project = await resolveProject(req, req.query);
      const q = req.query;
      const page = Math.max(1, toInt(q.page) || 1);
      const pageSize = Math.min(100, Math.max(1, toInt(q.pageSize) || 10));

      const kindKey = q.kind || "content";
      if (!PAGE_KINDS[kindKey]) throw httpError(400, "Invalid page type filter", "INVALID_KIND");
      const isContentView = kindKey === "content";
      const where = { seoProjectId: project.id, kind: { in: PAGE_KINDS[kindKey] } };
      if (q.presence === "missing") where.inLatestCrawl = false;
      else if (q.presence !== "all") where.inLatestCrawl = true;

      const search = typeof q.search === "string" ? q.search.trim().slice(0, 200) : "";
      if (search) {
        where.OR = [
          { url: { contains: search, mode: "insensitive" } },
          { title: { contains: search, mode: "insensitive" } },
          { finalUrl: { contains: search, mode: "insensitive" } },
        ];
      }
      if (!isContentView && (q.status || q.issue || q.scoreBand)) {
        throw httpError(400, "Status, issue and score filters apply to content pages only", "INVALID_FILTER");
      }
      if (q.status) {
        if (!PAGE_STATUSES.includes(q.status)) throw httpError(400, "Invalid status filter", "INVALID_STATUS");
        where.status = q.status;
      }
      if (q.issue) {
        if (q.issue === "any") where.issueCount = { gt: 0 };
        else if (q.issue === "none") where.issueCount = 0;
        else if (AUDIT_RULES[q.issue]) where.issueCodes = { has: q.issue };
        else throw httpError(400, "Invalid issue filter", "INVALID_ISSUE");
      }
      if (q.scoreBand) {
        const bands = {
          good: { gte: 80 },
          fair: { gte: 50, lt: 80 },
          poor: { lt: 50 },
          unscored: null,
        };
        if (!(q.scoreBand in bands)) throw httpError(400, "Invalid score filter", "INVALID_SCORE_BAND");
        where.score = bands[q.scoreBand];
      }

      let sortField = SORT_FIELDS[q.sort] || "url";
      if (!isContentView && !NON_CONTENT_SORT.has(sortField)) sortField = "url";
      const dir = q.dir === "desc" ? "desc" : "asc";
      const orderBy = [
        NON_NULL_SORT.has(sortField) ? { [sortField]: dir } : { [sortField]: { sort: dir, nulls: "last" } },
        { id: "asc" },
      ];

      const [total, rows] = await Promise.all([
        prisma.seoContentPage.count({ where }),
        prisma.seoContentPage.findMany({
          where,
          orderBy,
          skip: (page - 1) * pageSize,
          take: pageSize,
          select: {
            id: true, seoProjectId: true, url: true, kind: true, finalUrl: true, httpStatus: true,
            finalStatus: true, errorReason: true, isRedirect: true,
            fetchError: true, title: true, h1: true, wordCount: true, score: true, issueCount: true,
            issueCodes: true, issues: true, status: true, inLatestCrawl: true, lastCrawledAt: true,
          },
        }),
      ]);
      res.json({ items: rows.map(mapPageRow), total, page, pageSize });
    } catch (err) {
      sendError(res, err, "list pages");
    }
  });

  router.get("/content/pages/:pageId", async (req, res) => {
    try {
      const { page } = await resolvePage(req, req.query);
      const snapshots = await prisma.seoContentPageSnapshot.findMany({
        where: { pageId: page.id, seoProjectId: page.seoProjectId },
        orderBy: { id: "desc" },
        take: 20,
      });
      res.json(mapPageDetail(page, snapshots));
    } catch (err) {
      sendError(res, err, "page detail");
    }
  });

  router.patch("/content/pages/:pageId/status", async (req, res) => {
    try {
      const { page } = await resolvePage(req, req.body || {});
      const status = req.body?.status;
      if (!PAGE_STATUSES.includes(status)) throw httpError(400, "Invalid status", "INVALID_STATUS");
      if (page.kind !== "content") throw httpError(400, "Only content pages have a review status", "NOT_CONTENT_PAGE");
      const updated = await prisma.seoContentPage.update({
        where: { id: page.id },
        data: { status },
      });
      res.json(mapPageRow(updated));
    } catch (err) {
      sendError(res, err, "update status");
    }
  });

  router.post("/content/pages/:pageId/recrawl", async (req, res) => {
    let project = null;
    let locked = false;
    try {
      const resolved = await resolvePage(req, req.body || {});
      project = resolved.project;
      const { page } = resolved;
      if (!project.websiteUrl) throw httpError(400, "This project has no website URL set", "MISSING_WEBSITE_URL");
      if (lockedProjects.has(project.id)) throw httpError(409, "A crawl is already running for this project", "CRAWL_RUNNING");
      lockedProjects.add(project.id);
      locked = true;
      const running = await findActiveCrawl(project.id);
      if (running) throw httpError(409, "A crawl is already running for this project", "CRAWL_RUNNING");

      let result;
      try {
        result = await crawlSinglePage(page.url, project.websiteUrl, { timeoutMs: 10000 });
      } catch (err) {
        throw httpError(400, err.message, err.code || "RECRAWL_FAILED");
      }
      if (result.skip) {
        result.kind = "error";
        result.errorReason = `Not an HTML page (${result.contentType || "unknown type"})`;
        result.extracted = null;
      }
      const record = toRecord(result);
      const now = new Date();
      await prisma.seoContentPage.update({
        where: { id: page.id },
        data: { ...record, lastCrawledAt: now, inLatestCrawl: true },
      });
      await reauditProject(project.id, page.id);
      const updated = await prisma.seoContentPage.findUnique({ where: { id: page.id } });
      await prisma.seoContentPageSnapshot.create({
        data: {
          ...snapshotData(updated),
          seoProjectId: project.id,
          pageId: page.id,
          crawlId: null,
          crawledAt: now,
        },
      });
      const snapshots = await prisma.seoContentPageSnapshot.findMany({
        where: { pageId: page.id, seoProjectId: project.id },
        orderBy: { id: "desc" },
        take: 20,
      });
      res.json(mapPageDetail(updated, snapshots));
    } catch (err) {
      sendError(res, err, "recrawl page");
    } finally {
      if (locked && project) lockedProjects.delete(project.id);
    }
  });
};