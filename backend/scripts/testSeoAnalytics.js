const assert = require("assert");
const registerAnalytics = require("../lib/seoAnalyticsRoutes");
const registerTechnical = require("../lib/seoTechnicalRoutes");
const registerContent = require("../lib/seoContentRoutes");

const { summarizeKeywords, mapCrawlStatus, buildKeywordPerformance, buildIssueBreakdown } = registerAnalytics.helpers;
const results = [];

async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, error: err.message });
  }
}

function matches(row, where) {
  for (const [k, v] of Object.entries(where || {})) {
    if (v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date)) {
      if ("gt" in v && !(row[k] > v.gt)) return false;
      if ("not" in v && row[k] === v.not) return false;
      continue;
    }
    if (row[k] !== v) return false;
  }
  return true;
}

function table(rows) {
  const filter = (where) => rows.filter((r) => matches(r, where));
  return {
    rows,
    findMany: async ({ where } = {}) => filter(where),
    findFirst: async ({ where } = {}) => filter(where).sort((a, b) => b.id - a.id)[0] || null,
    count: async ({ where } = {}) => filter(where).length,
    aggregate: async ({ where }) => {
      const list = filter(where).filter((r) => r.score != null);
      return { _avg: { score: list.length ? list.reduce((s, r) => s + r.score, 0) / list.length : null }, _count: { score: list.length } };
    },
    groupBy: async ({ by, where }) => {
      const map = new Map();
      for (const r of filter(where)) {
        const key = JSON.stringify(by.map((f) => r[f]));
        const entry = map.get(key) || { row: Object.fromEntries(by.map((f) => [f, r[f]])), n: 0 };
        entry.n += 1;
        map.set(key, entry);
      }
      return [...map.values()].map((e) => ({ ...e.row, _count: { _all: e.n } }));
    },
  };
}

const d = (s) => new Date(s);
const recent = new Date();

function makePrisma() {
  return {
    seoKeyword: table([
      { id: 1, seoProjectId: 10, keyword: "seo agency", rank: 15, createdAt: d("2026-09-01") },
      { id: 2, seoProjectId: 10, keyword: "SEO Agency ", rank: 2, createdAt: d("2026-09-10") },
      { id: 3, seoProjectId: 10, keyword: "local seo", rank: null, createdAt: d("2026-09-05") },
      { id: 4, seoProjectId: 10, keyword: "audit tool", rank: 8, createdAt: d("2026-09-06") },
      { id: 5, seoProjectId: 20, keyword: "other", rank: 1, createdAt: d("2026-09-06") },
      { id: 12, seoProjectId: 30, keyword: "beta", rank: 4, createdAt: d("2026-09-03") },
      { id: 6, seoProjectId: 30, keyword: "alpha", rank: 5, createdAt: d("2026-09-01") },
      { id: 7, seoProjectId: 30, keyword: "Alpha", rank: 12, createdAt: d("2026-09-02") },
      { id: 8, seoProjectId: 30, keyword: "beta", rank: 20, createdAt: d("2026-09-01") },
      { id: 9, seoProjectId: 30, keyword: "beta", rank: 6, createdAt: d("2026-09-02") },
      { id: 10, seoProjectId: 30, keyword: "gamma", rank: 9, createdAt: d("2026-09-01") },
      { id: 11, seoProjectId: 30, keyword: "gamma", rank: null, createdAt: d("2026-09-02") },
      { id: 13, seoProjectId: 30, keyword: "delta", rank: null, createdAt: d("2026-09-01") },
      { id: 14, seoProjectId: 30, keyword: "delta", rank: 7, createdAt: d("2026-09-02") },
      { id: 15, seoProjectId: 30, keyword: "epsilon", rank: 8, createdAt: d("2026-09-01") },
      { id: 16, seoProjectId: 30, keyword: "epsilon", rank: 8, createdAt: d("2026-09-02") },
      { id: 17, seoProjectId: 30, keyword: "zeta", rank: 25, createdAt: d("2026-09-02") },
    ]),
    seoBacklinkSnapshot: table([
      { id: 1, seoProjectId: 10, totalBacklinks: 100, totalReferringDomains: 10, authorityScore: 20, fetchedAt: d("2026-08-01") },
      { id: 2, seoProjectId: 10, totalBacklinks: 120, totalReferringDomains: null, authorityScore: null, fetchedAt: d("2026-09-01") },
    ]),
    seoBacklink: table([
      { id: 1, seoProjectId: 10, snapshotId: 2 },
      { id: 2, seoProjectId: 10, snapshotId: 2 },
      { id: 3, seoProjectId: 10, snapshotId: 1 },
    ]),
    seoContentCrawl: table([
      { id: 1, seoProjectId: 10, status: "completed", startedAt: d("2026-09-01"), finishedAt: d("2026-09-01"), updatedAt: d("2026-09-01") },
      { id: 2, seoProjectId: 10, status: "running", startedAt: recent, finishedAt: null, updatedAt: recent },
      { id: 3, seoProjectId: 20, status: "running", startedAt: d("2026-01-01"), finishedAt: null, updatedAt: d("2026-01-01") },
    ]),
    seoContentPage: table([
      { id: 1, seoProjectId: 10, inLatestCrawl: true, kind: "content", issueCount: 2, score: 80 },
      { id: 2, seoProjectId: 10, inLatestCrawl: true, kind: "content", issueCount: 0, score: 61 },
      { id: 3, seoProjectId: 10, inLatestCrawl: true, kind: "redirect", issueCount: 0, score: null },
      { id: 4, seoProjectId: 10, inLatestCrawl: false, kind: "content", issueCount: 5, score: 10 },
    ]),
    seoTechnicalCrawl: table([
      { id: 1, seoProjectId: 10, status: "failed", startedAt: d("2026-09-02"), finishedAt: d("2026-09-02"), updatedAt: d("2026-09-02"), errorMessage: "Website could not be reached" },
      { id: 2, seoProjectId: 30, status: "completed", startedAt: d("2026-09-03"), finishedAt: d("2026-09-03"), updatedAt: d("2026-09-03"), errorMessage: null },
      { id: 3, seoProjectId: 20, status: "running", startedAt: d("2026-01-01"), finishedAt: null, updatedAt: d("2026-01-01"), errorMessage: null },
    ]),
    seoTechnicalUrl: table([
      ...[1, 2, 3].map((n) => ({ id: n, seoProjectId: 30, inLatestCrawl: true, urlType: "page", indexability: "indexable" })),
      { id: 4, seoProjectId: 30, inLatestCrawl: true, urlType: "page", indexability: "not_indexable" },
      { id: 5, seoProjectId: 30, inLatestCrawl: true, urlType: "redirect", indexability: "not_indexable" },
      { id: 6, seoProjectId: 30, inLatestCrawl: true, urlType: "redirect", indexability: "not_indexable" },
      { id: 7, seoProjectId: 30, inLatestCrawl: true, urlType: "client_error", indexability: "not_indexable" },
      { id: 8, seoProjectId: 30, inLatestCrawl: true, urlType: "server_error", indexability: "not_indexable" },
      { id: 9, seoProjectId: 30, inLatestCrawl: false, urlType: "page", indexability: "indexable" },
      { id: 10, seoProjectId: 20, inLatestCrawl: false, urlType: "page", indexability: "indexable" },
    ]),
    seoTechnicalIssue: table([
      { id: 1, seoProjectId: 20, severity: "critical", category: "Status Codes", code: "BROKEN_URL" },
      { id: 2, seoProjectId: 30, severity: "critical", category: "Status Codes", code: "BROKEN_URL" },
      { id: 3, seoProjectId: 30, severity: "critical", category: "Status Codes", code: "SERVER_ERROR" },
      { id: 4, seoProjectId: 30, severity: "notice", category: "Redirects", code: "REDIRECT" },
      { id: 5, seoProjectId: 30, severity: "notice", category: "Redirects", code: "REDIRECT" },
      { id: 6, seoProjectId: 30, severity: "warning", category: "Redirects", code: "REDIRECT_CHAIN" },
      { id: 7, seoProjectId: 30, severity: "warning", category: "Indexability", code: "NOINDEX" },
      { id: 8, seoProjectId: 30, severity: "notice", category: "Canonicals", code: "CANONICAL_MISSING" },
      { id: 9, seoProjectId: 30, severity: "notice", category: "Canonicals", code: "CANONICAL_MISSING" },
      { id: 10, seoProjectId: 30, severity: "notice", category: "Canonicals", code: "CANONICAL_MISSING" },
    ]),
  };
}

const projects = {
  10: { id: 10, clientId: 1, name: "A", websiteUrl: "https://a.com", location: "India" },
  20: { id: 20, clientId: 2, name: "B", websiteUrl: "https://b.com", location: "India" },
  30: { id: 30, clientId: 3, name: "C", websiteUrl: "https://c.com", location: "India" },
};

async function getSeoScopedProject(user, id, clientId) {
  const p = projects[id];
  if (!p || !user || user.blockedClients?.includes(p.clientId)) return null;
  if (clientId != null && p.clientId !== clientId) return null;
  return p;
}

function makeRouter() {
  const handlers = {};
  const reg = (m) => (path, fn) => { handlers[`${m} ${path}`] = fn; };
  return { handlers, get: reg("GET"), post: reg("POST"), put: reg("PUT"), patch: reg("PATCH"), delete: reg("DELETE") };
}

async function call(handler, query, user = { id: 1 }) {
  let status = 200;
  let body = null;
  const res = { status(s) { status = s; return this; }, json(b) { body = b; return this; } };
  await handler({ query, user }, res);
  return { status, body };
}

(async () => {
  const prisma = makePrisma();
  const router = makeRouter();
  registerAnalytics(router, { prisma, getSeoScopedProject });
  const overview = router.handlers["GET /analytics/overview"];
  const keywordsRoute = router.handlers["GET /analytics/keywords"];
  const technicalRoute = router.handlers["GET /analytics/technical"];
  const names = (body) => body.keywords.map((k) => k.keyword);

  await test("keyword summary uses the latest check per keyword", () => {
    const s = summarizeKeywords(prisma.seoKeyword.rows.filter((r) => r.seoProjectId === 10));
    assert.strictEqual(s.trackedKeywords, 3);
    assert.strictEqual(s.totalChecks, 4);
    assert.strictEqual(s.rankedKeywords, 2);
    assert.strictEqual(s.top3, 1);
    assert.strictEqual(s.top10, 2);
    assert.strictEqual(s.averagePosition, 5);
    assert.strictEqual(+new Date(s.lastCheckedAt), +d("2026-09-10"));
  });

  await test("keyword summary reports unavailable, not zero", () => {
    assert.deepStrictEqual(summarizeKeywords([]), { available: false });
  });

  await test("stale running crawl is reported as interrupted", () => {
    const c = mapCrawlStatus({ id: 1, status: "running", startedAt: d("2026-01-01"), updatedAt: d("2026-01-01") });
    assert.strictEqual(c.status, "interrupted");
    assert.strictEqual(c.active, false);
  });

  await test("overview returns real project metrics", async () => {
    const { status, body } = await call(overview, { seoProjectId: "10", clientId: "1" });
    assert.strictEqual(status, 200);
    assert.strictEqual(body.project.id, 10);
    assert.strictEqual(body.keywords.trackedKeywords, 3);
    assert.strictEqual(body.backlinks.totalBacklinks, 120);
    assert.strictEqual(body.backlinks.referringDomains, null, "null stays null");
    assert.strictEqual(body.backlinks.listedDomains, 2);
    assert.strictEqual(body.backlinks.snapshots, 2);
    assert.strictEqual(body.content.available, true);
    assert.strictEqual(body.content.contentPages, 2);
    assert.strictEqual(body.content.pagesWithIssues, 1);
    assert.strictEqual(body.content.averageScore, 71);
    assert.strictEqual(body.content.latestCrawl.status, "running");
    assert.strictEqual(body.content.latestCrawl.active, true);
  });

  await test("technical without completed crawl has no metric values", async () => {
    const { body } = await call(overview, { seoProjectId: "10", clientId: "1" });
    assert.strictEqual(body.technical.available, false);
    assert.strictEqual(body.technical.issues, undefined);
    assert.strictEqual(body.technical.urlsDiscovered, undefined);
    assert.strictEqual(body.technical.latestCrawl.status, "failed");
    assert.strictEqual(body.technical.latestCrawl.errorMessage, "Website could not be reached");
  });

  await test("overview never mixes another project's data", async () => {
    const { body } = await call(overview, { seoProjectId: "20", clientId: "2" });
    assert.strictEqual(body.keywords.trackedKeywords, 1);
    assert.strictEqual(body.backlinks.available, false);
    assert.strictEqual(body.content.available, false);
    assert.strictEqual(body.content.contentPages, undefined);
    assert.strictEqual(body.content.latestCrawl.status, "interrupted");
    assert.strictEqual(body.technical.available, false);
  });

  await test("overview blocks cross-client and unauthorised access", async () => {
    assert.strictEqual((await call(overview, { seoProjectId: "20", clientId: "1" })).status, 404);
    assert.strictEqual((await call(overview, { seoProjectId: "10", clientId: "1" }, { id: 2, blockedClients: [1] })).status, 404);
    assert.strictEqual((await call(overview, { seoProjectId: "999" })).status, 404);
  });

  await test("overview validates input", async () => {
    assert.strictEqual((await call(overview, {})).status, 400);
    assert.strictEqual((await call(overview, { seoProjectId: "abc" })).status, 400);
    assert.strictEqual((await call(overview, { seoProjectId: "10", clientId: "x" })).status, 404);
  });

  await test("overview hides internal errors", async () => {
    const broken = makeRouter();
    const failing = { ...makePrisma(), seoKeyword: { findMany: async () => { throw new Error("db down"); } } };
    const log = console.error;
    console.error = () => {};
    registerAnalytics(broken, { prisma: failing, getSeoScopedProject });
    const { status, body } = await call(broken.handlers["GET /analytics/overview"], { seoProjectId: "10" });
    console.error = log;
    assert.strictEqual(status, 500);
    assert.strictEqual(body.error, "Server error");
  });

  await test("keyword performance compares latest with previous check", async () => {
    const { status, body } = await call(keywordsRoute, { seoProjectId: "30", clientId: "3" });
    assert.strictEqual(status, 200);
    assert.strictEqual(body.available, true);
    const by = Object.fromEntries(body.keywords.map((k) => [k.keyword.toLowerCase(), k]));
    assert.strictEqual(by.alpha.currentRank, 12);
    assert.strictEqual(by.alpha.previousRank, 5);
    assert.strictEqual(by.alpha.change, "declined");
    assert.strictEqual(by.alpha.positionChange, -7);
    assert.strictEqual(by.alpha.checks, 2, "case variants share one history");
    assert.strictEqual(by.beta.currentRank, 4, "insertion order does not matter");
    assert.strictEqual(by.beta.previousRank, 6);
    assert.strictEqual(by.beta.positionChange, 2);
    assert.strictEqual(by.beta.change, "improved");
    assert.strictEqual(by.delta.change, "improved");
    assert.strictEqual(by.delta.positionChange, null, "no fabricated position gain from N/L");
    assert.strictEqual(by.gamma.change, "declined");
    assert.strictEqual(by.gamma.currentRank, null);
    assert.strictEqual(by.gamma.previousRank, 9);
    assert.strictEqual(by.epsilon.change, "unchanged");
    assert.strictEqual(by.zeta.change, "new");
    assert.strictEqual(by.zeta.previousRank, null);
    assert.strictEqual(by.zeta.hasPrevious, false);
    assert.strictEqual(by.zeta.positionChange, null);
  });

  await test("keyword summary counts match real records", async () => {
    const { body } = await call(keywordsRoute, { seoProjectId: "30", clientId: "3" });
    const s = body.summary;
    assert.strictEqual(s.trackedKeywords, 6);
    assert.strictEqual(s.latestRecords, 6);
    assert.strictEqual(s.totalChecks, 12);
    assert.strictEqual(s.rankedKeywords, 5);
    assert.strictEqual(s.improving, 2);
    assert.strictEqual(s.declining, 2);
    assert.strictEqual(s.unchanged, 1);
    assert.strictEqual(s.noPreviousCheck, 1);
    assert.strictEqual(s.notListed, 1);
    assert.strictEqual(s.needsAttention, 3);
    assert.strictEqual(+new Date(s.lastCheckedAt), +d("2026-09-03"));
    assert.strictEqual(body.total, 6);
  });

  await test("keyword attention reasons are explicit", async () => {
    const { body } = await call(keywordsRoute, { seoProjectId: "30", clientId: "3" });
    const by = Object.fromEntries(body.keywords.map((k) => [k.keyword.toLowerCase(), k]));
    assert.deepStrictEqual(by.alpha.attentionReasons, ["beyond_top_10", "dropped_positions"]);
    assert.deepStrictEqual(by.gamma.attentionReasons, ["dropped_out"]);
    assert.deepStrictEqual(by.zeta.attentionReasons, ["beyond_top_10"]);
    assert.strictEqual(by.beta.needsAttention, false);
    assert.strictEqual(by.epsilon.needsAttention, false);
  });

  await test("keyword rows sort best rank first with N/L last", async () => {
    const { body } = await call(keywordsRoute, { seoProjectId: "30", clientId: "3" });
    assert.deepStrictEqual(names(body).map((n) => n.toLowerCase()), ["beta", "delta", "epsilon", "alpha", "zeta", "gamma"]);
  });

  await test("keyword filters narrow rows but keep summary totals", async () => {
    const run = (filter) => call(keywordsRoute, { seoProjectId: "30", clientId: "3", filter });
    const lower = (r) => names(r.body).map((n) => n.toLowerCase());
    assert.deepStrictEqual(lower(await run("improving")), ["beta", "delta"]);
    assert.deepStrictEqual(lower(await run("declining")), ["alpha", "gamma"]);
    assert.deepStrictEqual(lower(await run("not_listed")), ["gamma"]);
    assert.deepStrictEqual(lower(await run("attention")), ["alpha", "zeta", "gamma"]);
    const all = await run("all");
    assert.strictEqual(all.body.total, 6);
    const filtered = await run("declining");
    assert.strictEqual(filtered.body.total, 2);
    assert.strictEqual(filtered.body.summary.trackedKeywords, 6);
    assert.strictEqual(filtered.body.filter, "declining");
    assert.strictEqual((await run("bogus")).status, 400);
    assert.strictEqual((await run("bogus")).body.code, "INVALID_FILTER");
  });

  await test("keyword history is never modified by analytics", async () => {
    const before = JSON.stringify(prisma.seoKeyword.rows);
    await call(keywordsRoute, { seoProjectId: "30", clientId: "3" });
    await call(keywordsRoute, { seoProjectId: "10", clientId: "1", filter: "attention" });
    assert.strictEqual(JSON.stringify(prisma.seoKeyword.rows), before);
  });

  await test("single-check keywords report new, not fake change", async () => {
    const { body } = await call(keywordsRoute, { seoProjectId: "10", clientId: "1" });
    const by = Object.fromEntries(body.keywords.map((k) => [k.keyword.toLowerCase(), k]));
    assert.strictEqual(body.summary.trackedKeywords, 3);
    assert.strictEqual(by["seo agency"].change, "improved");
    assert.strictEqual(by["seo agency"].positionChange, 13);
    assert.strictEqual(by["local seo"].change, "new");
    assert.strictEqual(by["local seo"].currentRank, null);
    assert.strictEqual(by["audit tool"].change, "new");
    assert.strictEqual(body.summary.improving, 1);
    assert.strictEqual(body.summary.declining, 0);
  });

  await test("keyword performance reports unavailable without history", () => {
    assert.deepStrictEqual(buildKeywordPerformance([]), { available: false, summary: null, keywords: [] });
    assert.strictEqual(buildKeywordPerformance([{ id: 1, keyword: "  ", rank: 3, createdAt: d("2026-09-01") }]).available, false);
    const zero = buildKeywordPerformance([{ id: 1, keyword: "x", rank: 0, createdAt: d("2026-09-01") }]);
    assert.strictEqual(zero.keywords[0].currentRank, null, "non-positive rank is N/L");
  });

  await test("keyword ties on time fall back to record id", () => {
    const same = d("2026-09-01");
    const result = buildKeywordPerformance([
      { id: 2, keyword: "k", rank: 3, createdAt: same },
      { id: 1, keyword: "k", rank: 9, createdAt: same },
    ]);
    assert.strictEqual(result.keywords[0].currentRank, 3);
    assert.strictEqual(result.keywords[0].previousRank, 9);
  });

  await test("keyword analytics never mixes another project's data", async () => {
    const other = await call(keywordsRoute, { seoProjectId: "20", clientId: "2" });
    assert.deepStrictEqual(names(other.body), ["other"]);
    const mine = await call(keywordsRoute, { seoProjectId: "30", clientId: "3" });
    assert.ok(!names(mine.body).includes("other"));
    assert.ok(!names(mine.body).includes("seo agency"));
  });

  await test("keyword analytics has clear empty state", async () => {
    const empty = makeRouter();
    registerAnalytics(empty, { prisma: { ...makePrisma(), seoKeyword: table([]) }, getSeoScopedProject });
    const { status, body } = await call(empty.handlers["GET /analytics/keywords"], { seoProjectId: "10", clientId: "1" });
    assert.strictEqual(status, 200);
    assert.strictEqual(body.available, false);
    assert.strictEqual(body.summary, null);
    assert.deepStrictEqual(body.keywords, []);
  });

  await test("technical performance returns real crawl metrics", async () => {
    const { status, body } = await call(technicalRoute, { seoProjectId: "30", clientId: "3" });
    assert.strictEqual(status, 200);
    assert.strictEqual(body.available, true);
    assert.strictEqual(body.project.id, 30);
    assert.deepStrictEqual(body.metrics, {
      urlsDiscovered: 8,
      crawlablePages: 4,
      indexablePages: 3,
      nonIndexablePages: 1,
      unknownIndexability: 0,
      redirects: 2,
      brokenUrls: 1,
      serverErrors: 1,
      failedUrls: 0,
      blockedUrls: 0,
    });
    assert.deepStrictEqual(body.issues, { total: 9, critical: 2, warning: 2, notice: 5 });
    assert.strictEqual(body.latestCrawl.status, "completed");
    assert.strictEqual(body.latestCrawl.active, false);
    assert.ok(body.lastCompletedAt);
  });

  await test("technical category breakdown and issue types", async () => {
    const { body } = await call(technicalRoute, { seoProjectId: "30", clientId: "3" });
    assert.deepStrictEqual(body.categoryBreakdown.map((c) => [c.category, c.total]), [
      ["Canonicals", 3], ["Redirects", 3], ["Status Codes", 2], ["Indexability", 1],
    ]);
    assert.strictEqual(body.selection.category, null);
    assert.strictEqual(body.selection.total, 9);
    assert.strictEqual(body.issueTypes.length, 6);
    assert.strictEqual(body.issueTypes[0].severity, "critical");
    assert.strictEqual(body.issueTypes[0].title.length > 0, true);
    assert.ok(body.knownCategories.includes("Redirects"));
  });

  await test("technical category filter narrows issue types only", async () => {
    const { status, body } = await call(technicalRoute, { seoProjectId: "30", clientId: "3", category: "Redirects" });
    assert.strictEqual(status, 200);
    assert.strictEqual(body.category, "Redirects");
    assert.deepStrictEqual(body.issueTypes.map((t) => [t.code, t.count]), [["REDIRECT_CHAIN", 1], ["REDIRECT", 2]]);
    assert.deepStrictEqual(body.selection, { category: "Redirects", total: 3, critical: 0, warning: 1, notice: 2 });
    assert.strictEqual(body.issues.total, 9, "project totals stay unfiltered");
    assert.strictEqual(body.metrics.redirects, 2);
    const bad = await call(technicalRoute, { seoProjectId: "30", clientId: "3", category: "Bogus" });
    assert.strictEqual(bad.status, 400);
    assert.strictEqual(bad.body.code, "INVALID_CATEGORY");
  });

  await test("technical analytics ignores URLs outside the latest crawl", async () => {
    const { body } = await call(technicalRoute, { seoProjectId: "30", clientId: "3" });
    assert.strictEqual(body.metrics.indexablePages, 3, "missing URL is excluded");
    assert.strictEqual(body.metrics.urlsDiscovered, 8);
  });

  await test("technical analytics has no fake metrics without a crawl", async () => {
    const failed = await call(technicalRoute, { seoProjectId: "10", clientId: "1" });
    assert.strictEqual(failed.body.available, false);
    assert.strictEqual(failed.body.metrics, undefined);
    assert.strictEqual(failed.body.issues, undefined);
    assert.strictEqual(failed.body.latestCrawl.status, "failed");
    assert.strictEqual(failed.body.latestCrawl.errorMessage, "Website could not be reached");
    const stale = await call(technicalRoute, { seoProjectId: "20", clientId: "2" });
    assert.strictEqual(stale.body.available, false);
    assert.strictEqual(stale.body.latestCrawl.status, "interrupted");
    assert.strictEqual(stale.body.latestCrawl.active, false);
    assert.strictEqual(stale.body.issueTypes, undefined, "other project issues stay hidden");
  });

  await test("technical analytics is project isolated", async () => {
    const other = await call(technicalRoute, { seoProjectId: "20", clientId: "2" });
    assert.strictEqual(other.body.project.id, 20);
    const mine = await call(technicalRoute, { seoProjectId: "30", clientId: "3" });
    assert.strictEqual(mine.body.issues.total, 9, "project 20 issue not counted");
  });

  await test("issue breakdown handles empty and unknown codes", () => {
    const empty = buildIssueBreakdown([], "");
    assert.deepStrictEqual(empty.totals, { total: 0, critical: 0, warning: 0, notice: 0 });
    assert.deepStrictEqual(empty.types, []);
    const odd = buildIssueBreakdown([{ category: "Custom", severity: "notice", code: "MYSTERY", _count: { _all: 2 } }], "");
    assert.strictEqual(odd.types[0].title, "MYSTERY");
  });

  await test("new analytics endpoints block cross-client and invalid access", async () => {
    for (const route of [keywordsRoute, technicalRoute]) {
      assert.strictEqual((await call(route, { seoProjectId: "30", clientId: "1" })).status, 404);
      assert.strictEqual((await call(route, { seoProjectId: "30", clientId: "3" }, { id: 2, blockedClients: [3] })).status, 404);
      assert.strictEqual((await call(route, { seoProjectId: "999" })).status, 404);
      assert.strictEqual((await call(route, {})).status, 400);
      assert.strictEqual((await call(route, { seoProjectId: "abc" })).status, 400);
      assert.strictEqual((await call(route, { seoProjectId: "30", clientId: "x" })).status, 404);
    }
  });

  await test("new analytics endpoints hide internal errors", async () => {
    const broken = makeRouter();
    const failing = {
      ...makePrisma(),
      seoKeyword: { findMany: async () => { throw new Error("db down"); } },
      seoTechnicalCrawl: { findFirst: async () => { throw new Error("db down"); } },
    };
    const log = console.error;
    console.error = () => {};
    registerAnalytics(broken, { prisma: failing, getSeoScopedProject });
    const kw = await call(broken.handlers["GET /analytics/keywords"], { seoProjectId: "10" });
    const tc = await call(broken.handlers["GET /analytics/technical"], { seoProjectId: "10" });
    console.error = log;
    for (const r of [kw, tc]) {
      assert.strictEqual(r.status, 500);
      assert.strictEqual(r.body.error, "Server error");
    }
  });

  await test("overview keeps Part 1 shape after Part 2", async () => {
    const { body } = await call(overview, { seoProjectId: "30", clientId: "3" });
    assert.strictEqual(body.keywords.trackedKeywords, 6);
    assert.strictEqual(body.technical.issues.total, 9);
    assert.strictEqual(body.technical.crawlablePages, 4);
    assert.strictEqual(body.technical.indexablePages, 3);
  });

  await test("existing SEO route modules still register alongside analytics", () => {
    const all = makeRouter();
    registerContent(all, { prisma: makePrisma(), getSeoScopedProject });
    registerTechnical(all, { prisma: makePrisma(), getSeoScopedProject });
    registerAnalytics(all, { prisma: makePrisma(), getSeoScopedProject });
    for (const key of ["GET /content/summary", "GET /technical/summary", "GET /technical/crawls", "GET /analytics/overview", "GET /analytics/keywords", "GET /analytics/technical"]) {
      assert.ok(all.handlers[key], key);
    }
  });

  for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.ok ? "" : ` — ${r.error}`}`);
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})();
