const assert = require("assert");
const http = require("http");
const { createUrlGuard, siteKey } = require("../lib/seoContentCrawler");
const { auditRobots, isAllowedForAgent } = require("../lib/seoRobotsAudit");
const { auditSitemaps } = require("../lib/seoSitemapAudit");

const ROBOTS = `User-agent: *
Disallow: /private/
Allow: /private/open

Sitemap: %ORIGIN%/sitemap_index.xml
`;

const INDEX_XML = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap><loc>%ORIGIN%/sitemap-pages.xml</loc></sitemap>
  <sitemap><loc>%ORIGIN%/sitemap-broken.xml</loc></sitemap>
</sitemapindex>`;

const PAGES_XML = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>%ORIGIN%/</loc></url>
  <url><loc>%ORIGIN%/about</loc></url>
  <url><loc>%ORIGIN%/about/</loc></url>
  <url><loc>%ORIGIN%/gone</loc></url>
  <url><loc>%ORIGIN%/moved</loc></url>
  <url><loc>%ORIGIN%/private/secret</loc></url>
  <url><loc>not-a-url</loc></url>
  <url><loc>https://elsewhere.test/page</loc></url>
</urlset>`;

function start(port) {
  const server = http.createServer((req, res) => {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const fill = (s) => s.split("%ORIGIN%").join(origin);
    const url = req.url.split("?")[0];
    if (url === "/robots.txt") {
      res.writeHead(200, { "Content-Type": "text/plain" });
      return res.end(fill(ROBOTS));
    }
    if (url === "/sitemap_index.xml") {
      res.writeHead(200, { "Content-Type": "application/xml" });
      return res.end(fill(INDEX_XML));
    }
    if (url === "/sitemap-pages.xml") {
      res.writeHead(200, { "Content-Type": "application/xml" });
      return res.end(fill(PAGES_XML));
    }
    if (url === "/sitemap-broken.xml") {
      res.writeHead(500, { "Content-Type": "text/plain" });
      return res.end("boom");
    }
    if (url === "/sitemap.xml" || url === "/sitemap-index.xml" || url === "/wp-sitemap.xml" || url === "/sitemap.xml.gz") {
      res.writeHead(404, { "Content-Type": "text/plain" });
      return res.end("not found");
    }
    if (url === "/gone") {
      res.writeHead(404, { "Content-Type": "text/html" });
      return res.end("<html><body>gone</body></html>");
    }
    if (url === "/moved") {
      res.writeHead(301, { Location: `${origin}/about` });
      return res.end();
    }
    res.writeHead(200, { "Content-Type": "text/html" });
    return res.end("<html><head><title>ok</title></head><body>ok</body></html>");
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}

(async () => {
  const server = await start(8080);
  const origin = `http://127.0.0.1:${server.address().port}`;
  const guard = createUrlGuard({ allowPrivateNetwork: true });
  const site = siteKey("127.0.0.1");
  const results = [];
  const check = (name, fn) => {
    try { fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, error: e.message }); }
  };

  const crawledUrls = new Map([
    [`${origin}/`, { urlType: "page", httpStatus: 200, noindex: false, inlinkCount: 3 }],
    [`${origin}/about`, { urlType: "page", httpStatus: 200, noindex: false, inlinkCount: 2 }],
    [`${origin}/orphan`, { urlType: "page", httpStatus: 200, noindex: false, inlinkCount: 1 }],
    [`${origin}/gone`, { urlType: "client_error", httpStatus: 404 }],
    [`${origin}/moved`, { urlType: "redirect", httpStatus: 301, finalUrl: `${origin}/about` }],
  ]);

  const robots = await auditRobots({
    origin,
    guard,
    urls: [...crawledUrls.keys(), `${origin}/private/secret`],
    importantUrls: [`${origin}/`],
  });

  check("robots.txt is fetched and parsed", () => {
    assert.strictEqual(robots.state, "found");
    assert.strictEqual(robots.httpStatus, 200);
    assert.strictEqual(robots.sitemaps.length, 1);
    assert.strictEqual(robots.ruleCount, 2);
  });

  check("robots.txt does not falsely claim Google is blocked", () => {
    assert.strictEqual(robots.googleBlockedSiteWide, false);
    assert.ok(!robots.issues.some((i) => i.code === "ROBOTS_BLOCKS_GOOGLE"));
  });

  check("robots.txt blocking rules match discovered URLs", () => {
    assert.strictEqual(robots.blockedCount, 1);
    assert.strictEqual(robots.blockedUrls[0].url, `${origin}/private/secret`);
    assert.ok(/Disallow: \/private\//.test(robots.blockedUrls[0].rule));
  });

  const robotsCheck = (url) => isAllowedForAgent(robots.groups, "googlebot", url).allowed;
  const sitemap = await auditSitemaps({
    origin,
    guard,
    site,
    declaredSitemaps: robots.sitemaps,
    crawledUrls,
    robotsCheck,
  });

  check("sitemap index and children are discovered", () => {
    assert.strictEqual(sitemap.state, "found");
    assert.strictEqual(sitemap.indexFileCount, 1);
    assert.strictEqual(sitemap.urlFileCount, 1);
    assert.ok(sitemap.files.some((f) => f.url.endsWith("/sitemap-broken.xml") && f.state === "error"));
    assert.ok(sitemap.files.some((f) => f.url.endsWith("/sitemap.xml") && f.state === "absent"));
  });

  check("sitemap counts are real, not fabricated", () => {
    assert.strictEqual(sitemap.counts.totalEntries, 8);
    assert.strictEqual(sitemap.counts.duplicates, 1);
    assert.strictEqual(sitemap.counts.invalid, 1);
    assert.strictEqual(sitemap.counts.offsite, 1);
    assert.strictEqual(sitemap.counts.broken, 1);
    assert.strictEqual(sitemap.counts.redirects, 1);
    assert.strictEqual(sitemap.counts.blocked, 1);
  });

  check("sitemap is compared with crawled URLs", () => {
    assert.strictEqual(sitemap.counts.inCrawl, 4);
    assert.strictEqual(sitemap.crawledNotInSitemap, 1);
    assert.ok(sitemap.missingFromSitemap.includes(`${origin}/orphan`));
  });

  check("sitemap issues are raised for real problems only", () => {
    const codes = sitemap.issues.map((i) => i.code);
    assert.ok(codes.includes("SITEMAP_DUPLICATE_URLS"));
    assert.ok(codes.includes("SITEMAP_INVALID_URLS"));
    assert.ok(codes.includes("SITEMAP_ERROR_URLS"));
    assert.ok(codes.includes("SITEMAP_REDIRECT_URLS"));
    assert.ok(codes.includes("SITEMAP_BLOCKED_URLS"));
    assert.ok(codes.includes("SITEMAP_FILE_PROBLEM"));
    assert.ok(!codes.includes("SITEMAP_MISSING"));
  });

  check("only reportable sitemap entries are stored", () => {
    assert.ok(sitemap.storedEntries.length > 0);
    assert.ok(sitemap.storedEntries.every((e) => e.state !== "ok" || e.occurrences > 1));
  });

  server.close();
  const missingServer = await start(8443);
  const missingOrigin = `http://127.0.0.1:${missingServer.address().port}`;
  missingServer.removeAllListeners("request");
  missingServer.on("request", (req, res) => {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("nope");
  });

  const noRobots = await auditRobots({ origin: missingOrigin, guard, urls: [] });
  check("missing robots.txt is handled gracefully", () => {
    assert.strictEqual(noRobots.state, "missing");
    assert.strictEqual(noRobots.issues[0].code, "ROBOTS_MISSING");
    assert.strictEqual(noRobots.googleBlockedSiteWide, false);
  });

  const noSitemap = await auditSitemaps({
    origin: missingOrigin, guard, site, declaredSitemaps: [], crawledUrls: new Map(), robotsCheck: null,
  });
  check("missing sitemap is handled gracefully", () => {
    assert.strictEqual(noSitemap.state, "missing");
    assert.strictEqual(noSitemap.counts.totalEntries, 0);
    assert.strictEqual(noSitemap.issues[0].code, "SITEMAP_MISSING");
  });

  missingServer.close();

  const failed = results.filter((r) => !r.ok);
  for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.ok ? "" : ` — ${r.error}`}`);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})();