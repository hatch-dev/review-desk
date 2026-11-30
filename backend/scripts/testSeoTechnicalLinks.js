const assert = require("assert");
const { analyzeTechnical, urlFormatIssues } = require("../lib/seoTechnicalAudit");
const registerRoutes = require("../lib/seoTechnicalRoutes");

const { extraSitemapIssues, classifyHostVariant, hostVariantUrls, summarizeDerived } = registerRoutes.helpers;
const results = [];

async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, error: err.message });
  }
}

function page(url, links = [], extra = {}) {
  return {
    url, isRedirect: false, httpStatus: 200, finalStatus: 200, finalUrl: url, redirectChain: [],
    fetchError: null, fetchErrorCode: null, depth: 1, hasHtml: true, pageTooLarge: false,
    xRobotsTag: null, robotsMetas: [], canonicalUrls: [url], canonicalRaw: [url], contentHash: url,
    internalLinks: links, rawInternalLinks: links, ...extra,
  };
}

function codes(derived, url) {
  return derived.get(url).issueCodes;
}

// Fake router and prisma
function makeRouter() {
  const handlers = {};
  const reg = (m) => (path, fn) => { handlers[`${m} ${path}`] = fn; };
  return { handlers, get: reg("GET"), post: reg("POST") };
}

function matches(row, where) {
  for (const [k, v] of Object.entries(where || {})) {
    if (k === "OR") { if (!v.some((w) => matches(row, w))) return false; continue; }
    if (v && typeof v === "object" && !Array.isArray(v)) {
      if ("has" in v && !(row[k] || []).includes(v.has)) return false;
      if ("contains" in v && !String(row[k] || "").toLowerCase().includes(v.contains.toLowerCase())) return false;
      continue;
    }
    if (row[k] !== v) return false;
  }
  return true;
}

function table(rows) {
  return {
    count: async ({ where }) => rows.filter((r) => matches(r, where)).length,
    findMany: async ({ where, skip = 0, take = 1000 }) => rows.filter((r) => matches(r, where)).slice(skip, skip + take),
    findFirst: async ({ where }) => rows.filter((r) => matches(r, where)).sort((a, b) => b.id - a.id)[0] || null,
  };
}

function makeApp() {
  const prisma = {
    seoTechnicalCrawl: table([
      { id: 1, seoProjectId: 10, status: "completed", limitReached: false },
      { id: 2, seoProjectId: 20, status: "completed", limitReached: true },
    ]),
    seoTechnicalSitemapUrl: table([
      { id: 1, seoProjectId: 10, state: "not_crawled", loc: "https://a.com/orphan", normalizedUrl: "https://a.com/orphan", httpStatus: 200, sitemapUrl: "https://a.com/sitemap.xml", detail: "Returns HTTP 200 but was not reached by the crawl" },
      { id: 2, seoProjectId: 10, state: "broken", loc: "https://a.com/dead", normalizedUrl: "https://a.com/dead", httpStatus: 404, sitemapUrl: "https://a.com/sitemap.xml", detail: null },
      { id: 3, seoProjectId: 20, state: "not_crawled", loc: "https://b.com/other", normalizedUrl: "https://b.com/other", httpStatus: 200, sitemapUrl: "https://b.com/sitemap.xml", detail: null },
    ]),
    seoTechnicalUrl: table([
      { id: 1, seoProjectId: 10, inLatestCrawl: true, urlType: "page", url: "https://a.com/lonely", httpStatus: 200, inlinkCount: 1, inlinkSamples: ["https://a.com/"], internalLinks: [], depth: 1, issueCodes: ["SINGLE_INLINK", "NO_INTERNAL_OUTLINKS"] },
      { id: 2, seoProjectId: 20, inLatestCrawl: true, urlType: "page", url: "https://b.com/lonely", httpStatus: 200, inlinkCount: 1, inlinkSamples: [], internalLinks: [], depth: 1, issueCodes: ["SINGLE_INLINK"] },
    ]),
  };
  const projects = { 10: { id: 10, clientId: 1, websiteUrl: "https://a.com" }, 20: { id: 20, clientId: 2, websiteUrl: "https://b.com" } };
  const getSeoScopedProject = async (user, id, clientId) => {
    const p = projects[id];
    if (!p || !user) return null;
    if (clientId != null && p.clientId !== clientId) return null;
    return p;
  };
  const router = makeRouter();
  registerRoutes(router, { prisma, getSeoScopedProject });
  return router.handlers;
}

async function call(handler, query) {
  let status = 200;
  let body = null;
  const res = { status(s) { status = s; return this; }, json(b) { body = b; return this; } };
  await handler({ query, user: { id: 1 } }, res);
  return { status, body };
}

(async () => {
  await test("flags uppercase, underscores, long URLs, many params and encoded chars", () => {
    const got = urlFormatIssues(`https://a.com/My_Page/%20x?a=1&b=2&c=3&d=4&${"z".repeat(100)}=1`).map((x) => x[0]);
    for (const c of ["URL_UPPERCASE", "URL_UNDERSCORES", "URL_TOO_LONG", "URL_MANY_PARAMS", "URL_UNSAFE_CHARS"]) assert.ok(got.includes(c), c);
  });

  await test("does not flag clean URLs or percent-encoded hex as uppercase", () => {
    assert.deepStrictEqual(urlFormatIssues("https://a.com/blog/seo-guide"), []);
    assert.ok(!urlFormatIssues("https://a.com/caf%C3%A9").map((x) => x[0]).includes("URL_UPPERCASE"));
  });

  await test("detects single-inlink, dead-end and no-inlink pages from crawl data", () => {
    const home = "https://a.com/";
    const records = [
      page(home, ["https://a.com/a", "https://a.com/b"], { depth: 0 }),
      page("https://a.com/a", ["https://a.com/b"]),
      page("https://a.com/b", [home]),
      page("https://a.com/c", []),
    ];
    const d = analyzeTechnical(records, { websiteUrl: home, primaryUrl: home });
    assert.ok(!codes(d, home).includes("NO_DIRECT_INLINKS"), "home is entry");
    assert.ok(codes(d, "https://a.com/a").includes("SINGLE_INLINK"));
    assert.ok(!codes(d, "https://a.com/b").includes("SINGLE_INLINK"));
    assert.ok(codes(d, "https://a.com/c").includes("NO_DIRECT_INLINKS"));
    assert.ok(codes(d, "https://a.com/c").includes("NO_INTERNAL_OUTLINKS"));
  });

  await test("detects double slashes in raw internal links", () => {
    const home = "https://a.com/";
    const records = [
      page(home, ["https://a.com/x"], { depth: 0, rawInternalLinks: ["https://a.com//x"] }),
      page("https://a.com/x", [home]),
    ];
    const d = analyzeTechnical(records, { websiteUrl: home, primaryUrl: home });
    assert.ok(codes(d, "https://a.com/x").includes("DOUBLE_SLASH_IN_LINKS"));
  });

  await test("summarizeDerived counts severities and categories", () => {
    const home = "https://a.com/";
    const d = analyzeTechnical([page(home, [], { depth: 0 }), page("https://a.com/Bad_Url", [home])], { websiteUrl: home, primaryUrl: home });
    const s = summarizeDerived(d);
    const total = Object.values(s.issueSummary.severity).reduce((a, b) => a + b, 0);
    assert.strictEqual(total, s.issues);
    assert.ok(s.issueSummary.category["URL Structure"] >= 2);
  });

  await test("sitemap orphan issue uses only not_crawled entries and respects crawl limit", () => {
    const sitemap = { entries: [
      { loc: "https://a.com/o", normalizedUrl: "https://a.com/o", state: "not_crawled", lastmod: "2026-01-01" },
      { loc: "https://a.com/ok", normalizedUrl: "https://a.com/ok", state: "ok", lastmod: null },
    ] };
    const full = extraSitemapIssues(sitemap, { crawlLimitReached: false });
    assert.strictEqual(full.length, 1);
    assert.strictEqual(full[0].code, "SITEMAP_ORPHAN_PAGES");
    assert.strictEqual(full[0].severity, "warning");
    assert.strictEqual(full[0].data.orphans, 1);
    const limited = extraSitemapIssues(sitemap, { crawlLimitReached: true });
    assert.strictEqual(limited[0].severity, "notice");
  });

  await test("sitemap lastmod validation flags invalid and future dates only", () => {
    const issues = extraSitemapIssues({ entries: [
      { loc: "https://a.com/1", state: "ok", lastmod: "31/01/2026" },
      { loc: "https://a.com/2", state: "ok", lastmod: "2099-01-01" },
      { loc: "https://a.com/3", state: "ok", lastmod: "2026-01-31T10:00:00+05:30" },
    ] }, { crawlLimitReached: false });
    const byCode = Object.fromEntries(issues.map((i) => [i.code, i]));
    assert.strictEqual(byCode.SITEMAP_INVALID_LASTMOD.data.invalid, 1);
    assert.strictEqual(byCode.SITEMAP_FUTURE_LASTMOD.data.future, 1);
  });

  await test("host variants exclude the primary URL", () => {
    const list = hostVariantUrls(new URL("https://www.a.com/"));
    assert.deepStrictEqual(list.sort(), ["http://a.com/", "http://www.a.com/", "https://a.com/"].sort());
  });

  await test("classifies host variant responses", () => {
    const primary = "https://a.com/";
    const ok = classifyHostVariant("http://a.com/", { status: 200, finalUrl: primary, redirectChain: [{ from: "http://a.com/", to: primary, status: 301 }] }, primary, "a.com");
    assert.strictEqual(ok.outcome, "ok");
    const dup = classifyHostVariant("https://www.a.com/", { status: 200, finalUrl: "https://www.a.com/", redirectChain: [] }, primary, "a.com");
    assert.strictEqual(dup.outcome, "no_redirect");
    const wrong = classifyHostVariant("http://a.com/", { status: 200, finalUrl: "https://a.com/home", redirectChain: [{ from: "http://a.com/", to: "https://a.com/home", status: 301 }] }, primary, "a.com");
    assert.strictEqual(wrong.outcome, "wrong_target");
    const down = classifyHostVariant("https://www.a.com/", { status: null, redirectChain: [], errorCode: "DNS_FAILED", error: "DNS failed" }, primary, "a.com");
    assert.strictEqual(down.outcome, "unreachable");
    const loop = classifyHostVariant("http://a.com/", { status: 301, errorCode: "REDIRECT_LOOP", redirectChain: [{ from: "x", to: "y", status: 301 }] }, primary, "a.com");
    assert.strictEqual(loop.outcome, "error");
  });

  const handlers = makeApp();
  const links = handlers["GET /technical/internal-links"];

  await test("internal-links endpoint returns orphan pages for the project only", async () => {
    const { status, body } = await call(links, { seoProjectId: "10", clientId: "1" });
    assert.strictEqual(status, 200);
    assert.strictEqual(body.kind, "orphan");
    assert.strictEqual(body.total, 1);
    assert.strictEqual(body.items[0].url, "https://a.com/orphan");
    assert.ok(body.items.every((i) => i.seoProjectId === 10));
    assert.strictEqual(body.counts.orphan, 1);
    assert.strictEqual(body.counts.single_inlink, 1);
    assert.strictEqual(body.crawlLimitReached, false);
  });

  await test("internal-links endpoint filters by issue code", async () => {
    const { body } = await call(links, { seoProjectId: "10", kind: "no_outlinks" });
    assert.strictEqual(body.total, 1);
    assert.strictEqual(body.items[0].urlId, 1);
    assert.strictEqual(body.items[0].outlinkCount, 0);
  });

  await test("internal-links endpoint reports crawl limit per project", async () => {
    const { body } = await call(links, { seoProjectId: "20", clientId: "2" });
    assert.strictEqual(body.crawlLimitReached, true);
    assert.ok(body.items.every((i) => i.seoProjectId === 20));
  });

  await test("internal-links endpoint blocks cross-client access", async () => {
    const { status, body } = await call(links, { seoProjectId: "20", clientId: "1" });
    assert.strictEqual(status, 404);
    assert.strictEqual(body.code, "PROJECT_NOT_FOUND");
  });

  await test("internal-links endpoint validates input", async () => {
    assert.strictEqual((await call(links, { seoProjectId: "10", kind: "bogus" })).status, 400);
    assert.strictEqual((await call(links, {})).status, 400);
    assert.strictEqual((await call(links, { seoProjectId: "99" })).status, 404);
  });

  await test("existing technical routes are still registered", () => {
    for (const key of [
      "GET /technical/summary", "POST /technical/crawls", "GET /technical/crawls", "GET /technical/issues",
      "GET /technical/urls", "GET /technical/site-audit", "POST /technical/site-audit", "GET /technical/sitemap/urls",
      "GET /technical/canonicals", "GET /technical/robots",
    ]) assert.ok(handlers[key], key);
  });

  for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.ok ? "" : ` — ${r.error}`}`);
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})();
