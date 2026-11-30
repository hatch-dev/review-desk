const assert = require("assert");
const { parseSitemapXml, classifyEntry } = require("../lib/seoSitemapAudit");
const { parseRobotsTxt, evaluatePath, isAllowedForAgent, groupsForAgent } = require("../lib/seoRobotsAudit");
const { auditCanonical } = require("../lib/seoCanonicalAudit");
const { analyzeTechnical } = require("../lib/seoTechnicalAudit");
const { sameSiteNormalizer, normalizeUrl, siteKey } = require("../lib/seoContentCrawler");
const { extractPageData } = require("../lib/seoContentExtract");

const results = [];
function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, error: err.message });
  }
}

const SITE = "example.com";
const PRIMARY = new URL("https://example.com/");
const toKey = sameSiteNormalizer(SITE, PRIMARY);

// ── Sitemap parsing

test("parses a urlset sitemap", () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
    <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
      <url><loc>https://example.com/a</loc><lastmod>2026-01-01</lastmod></url>
      <url><loc>https://example.com/b</loc></url>
    </urlset>`;
  const parsed = parseSitemapXml(xml);
  assert.strictEqual(parsed.type, "urlset");
  assert.strictEqual(parsed.entries.length, 2);
  assert.strictEqual(parsed.entries[0].loc, "https://example.com/a");
  assert.strictEqual(parsed.entries[0].lastmod, "2026-01-01");
});

test("parses a sitemap index", () => {
  const xml = `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
      <sitemap><loc>https://example.com/sitemap-posts.xml</loc></sitemap>
      <sitemap><loc>https://example.com/sitemap-pages.xml</loc></sitemap>
    </sitemapindex>`;
  const parsed = parseSitemapXml(xml);
  assert.strictEqual(parsed.type, "index");
  assert.strictEqual(parsed.entries.length, 2);
});

test("parses namespaced and CDATA loc values", () => {
  const xml = `<ns:urlset xmlns:ns="http://www.sitemaps.org/schemas/sitemap/0.9">
      <ns:url><ns:loc><![CDATA[https://example.com/c?a=1&amp;b=2]]></ns:loc></ns:url>
    </ns:urlset>`;
  const parsed = parseSitemapXml(xml);
  assert.strictEqual(parsed.entries.length, 1);
  assert.strictEqual(parsed.entries[0].loc, "https://example.com/c?a=1&b=2");
});

test("rejects an HTML page served as a sitemap", () => {
  const parsed = parseSitemapXml("<html><body>Not found</body></html>");
  assert.strictEqual(parsed.type, "invalid");
  assert.ok(/HTML page/.test(parsed.error));
});

test("reports an empty sitemap file", () => {
  assert.strictEqual(parseSitemapXml("").type, "empty");
});

test("classifies sitemap entries against crawl data", () => {
  const crawled = new Map([
    ["https://example.com/ok", { urlType: "page", httpStatus: 200, noindex: false }],
    ["https://example.com/gone", { urlType: "client_error", httpStatus: 404 }],
    ["https://example.com/moved", { urlType: "redirect", httpStatus: 301, finalUrl: "https://example.com/ok" }],
    ["https://example.com/hidden", { urlType: "page", httpStatus: 200, noindex: true }],
  ]);
  const ctx = { site: SITE, crawled, probes: new Map(), robotsCheck: null };
  assert.strictEqual(classifyEntry({ loc: "https://example.com/ok" }, ctx).state, "ok");
  assert.strictEqual(classifyEntry({ loc: "https://example.com/gone" }, ctx).state, "broken");
  assert.strictEqual(classifyEntry({ loc: "https://example.com/moved" }, ctx).state, "redirect");
  assert.strictEqual(classifyEntry({ loc: "https://example.com/hidden" }, ctx).state, "noindex");
  assert.strictEqual(classifyEntry({ loc: "/relative" }, ctx).state, "invalid");
  assert.strictEqual(classifyEntry({ loc: "" }, ctx).state, "invalid");
  assert.strictEqual(classifyEntry({ loc: "ftp://example.com/x" }, ctx).state, "invalid");
  assert.strictEqual(classifyEntry({ loc: "https://other.com/x" }, ctx).state, "offsite");
  assert.strictEqual(classifyEntry({ loc: "https://example.com/never" }, ctx).state, "unchecked");
});

test("classifies sitemap entries from live probes", () => {
  const probes = new Map([
    ["https://example.com/p404", { httpStatus: 404, isRedirect: false }],
    ["https://example.com/p500", { httpStatus: 500, isRedirect: false }],
    ["https://example.com/p301", { httpStatus: 301, isRedirect: true, finalUrl: "https://example.com/final" }],
    ["https://example.com/p200", { httpStatus: 200, isRedirect: false }],
  ]);
  const ctx = { site: SITE, crawled: new Map(), probes, robotsCheck: null };
  assert.strictEqual(classifyEntry({ loc: "https://example.com/p404" }, ctx).state, "broken");
  assert.strictEqual(classifyEntry({ loc: "https://example.com/p500" }, ctx).state, "server_error");
  assert.strictEqual(classifyEntry({ loc: "https://example.com/p301" }, ctx).state, "redirect");
  assert.strictEqual(classifyEntry({ loc: "https://example.com/p200" }, ctx).state, "not_crawled");
});

test("detects duplicate sitemap URLs after normalization", () => {
  const locs = ["https://example.com/a", "https://example.com/a/", "https://example.com/b"];
  const seen = new Set();
  let duplicates = 0;
  for (const loc of locs) {
    const key = normalizeUrl(loc);
    if (seen.has(key)) duplicates += 1;
    else seen.add(key);
  }
  assert.strictEqual(duplicates, 1);
});

// ── robots.txt

const ROBOTS = `# comment
User-agent: *
Disallow: /admin/
Disallow: /tmp
Allow: /admin/public
Crawl-delay: 5

User-agent: Googlebot
Disallow: /no-google/

Sitemap: https://example.com/sitemap.xml
Sitemap: https://example.com/sitemap-news.xml
`;

test("parses robots groups, rules and sitemaps", () => {
  const parsed = parseRobotsTxt(ROBOTS);
  assert.strictEqual(parsed.groups.length, 2);
  assert.deepStrictEqual(parsed.groups[0].agents, ["*"]);
  assert.strictEqual(parsed.groups[0].rules.length, 3);
  assert.strictEqual(parsed.groups[0].crawlDelay, 5);
  assert.deepStrictEqual(parsed.sitemaps, [
    "https://example.com/sitemap.xml",
    "https://example.com/sitemap-news.xml",
  ]);
});

test("selects the most specific user-agent group", () => {
  const parsed = parseRobotsTxt(ROBOTS);
  const google = groupsForAgent(parsed.groups, "googlebot");
  assert.strictEqual(google.length, 1);
  assert.deepStrictEqual(google[0].agents, ["googlebot"]);
  const bing = groupsForAgent(parsed.groups, "bingbot");
  assert.deepStrictEqual(bing[0].agents, ["*"]);
});

test("applies longest-match with Allow winning ties", () => {
  const parsed = parseRobotsTxt(ROBOTS);
  assert.strictEqual(evaluatePath(parsed.groups, "*", "/admin/secret").allowed, false);
  assert.strictEqual(evaluatePath(parsed.groups, "*", "/admin/public").allowed, true);
  assert.strictEqual(evaluatePath(parsed.groups, "*", "/tmp/file").allowed, false);
  assert.strictEqual(evaluatePath(parsed.groups, "*", "/about").allowed, true);
  assert.strictEqual(evaluatePath(parsed.groups, "googlebot", "/no-google/x").allowed, false);
  assert.strictEqual(evaluatePath(parsed.groups, "googlebot", "/admin/secret").allowed, true);
});

test("supports wildcards and end anchors", () => {
  const parsed = parseRobotsTxt("User-agent: *\nDisallow: /*.pdf$\nDisallow: /search?*");
  assert.strictEqual(isAllowedForAgent(parsed.groups, "*", "https://example.com/files/a.pdf").allowed, false);
  assert.strictEqual(isAllowedForAgent(parsed.groups, "*", "https://example.com/files/a.pdf.html").allowed, true);
  assert.strictEqual(isAllowedForAgent(parsed.groups, "*", "https://example.com/search?q=1").allowed, false);
});

test("treats an empty Disallow as allow-all", () => {
  const parsed = parseRobotsTxt("User-agent: *\nDisallow:");
  assert.strictEqual(evaluatePath(parsed.groups, "*", "/anything").allowed, true);
  assert.strictEqual(parsed.ruleCount, 0);
});

test("does not claim Google is blocked without a matching rule", () => {
  const parsed = parseRobotsTxt(ROBOTS);
  assert.strictEqual(evaluatePath(parsed.groups, "googlebot", "/").allowed, true);
  const blocking = parseRobotsTxt("User-agent: *\nDisallow: /");
  assert.strictEqual(evaluatePath(blocking.groups, "googlebot", "/").allowed, false);
});

test("records unparsable robots lines", () => {
  const parsed = parseRobotsTxt("User-agent: *\nthis is not a directive\nDisallow: /x");
  assert.strictEqual(parsed.unknownFields.length, 1);
});

// ── Canonicals

function pageRecord(url, canonicals, raws) {
  return {
    url,
    finalUrl: url,
    canonicalUrls: canonicals,
    canonicalRaw: raws || canonicals,
    robotsMetas: [],
    xRobotsTag: null,
  };
}

function canonicalOf(record, targets = {}) {
  return auditCanonical({
    record,
    toKey,
    site: SITE,
    lookupTarget: (t) => targets[t] || null,
    targetCanonicalOf: () => null,
  });
}

test("detects a missing canonical", () => {
  const out = canonicalOf(pageRecord("https://example.com/a", []));
  assert.strictEqual(out.status, "missing");
  assert.strictEqual(out.issues[0].code, "CANONICAL_MISSING");
});

test("accepts a valid self canonical", () => {
  const out = canonicalOf(pageRecord("https://example.com/a", ["https://example.com/a"]));
  assert.strictEqual(out.status, "self");
  assert.strictEqual(out.issues.length, 0);
});

test("flags normalization inconsistencies on a self canonical", () => {
  const out = canonicalOf(pageRecord("https://example.com/a", ["https://www.example.com/a/"]));
  assert.strictEqual(out.status, "self_normalized");
  assert.ok(out.issues.some((i) => i.code === "CANONICAL_NORMALIZATION"));
});

test("treats a healthy cross-page canonical as a notice, not an error", () => {
  const out = canonicalOf(
    pageRecord("https://example.com/a", ["https://example.com/b"]),
    { "https://example.com/b": { type: "page", httpStatus: 200, noindex: false } }
  );
  assert.strictEqual(out.status, "other");
  assert.strictEqual(out.issues.length, 1);
  assert.strictEqual(out.issues[0].code, "CANONICALIZED");
});

test("detects a canonical pointing at a redirect", () => {
  const out = canonicalOf(
    pageRecord("https://example.com/a", ["https://example.com/b"]),
    { "https://example.com/b": { type: "redirect", httpStatus: 301, finalUrl: "https://example.com/c" } }
  );
  assert.strictEqual(out.status, "redirect");
  assert.strictEqual(out.issues[0].code, "CANONICAL_TO_REDIRECT");
});

test("detects a canonical pointing at 4xx and 5xx", () => {
  const four = canonicalOf(
    pageRecord("https://example.com/a", ["https://example.com/b"]),
    { "https://example.com/b": { type: "client_error", httpStatus: 404 } }
  );
  assert.strictEqual(four.status, "error");
  assert.strictEqual(four.issues[0].code, "CANONICAL_TO_ERROR");
  const five = canonicalOf(
    pageRecord("https://example.com/a", ["https://example.com/b"]),
    { "https://example.com/b": { type: "server_error", httpStatus: 503 } }
  );
  assert.strictEqual(five.status, "error");
});

test("detects a malformed canonical", () => {
  const out = canonicalOf(pageRecord("https://example.com/a", ["not a url"], ["not a url"]));
  assert.strictEqual(out.status, "invalid");
  assert.strictEqual(out.issues[0].code, "CANONICAL_INVALID");
});

test("detects duplicate and conflicting canonical tags", () => {
  const dup = canonicalOf(pageRecord("https://example.com/a", ["https://example.com/a", "https://example.com/a"]));
  assert.ok(dup.issues.some((i) => i.code === "CANONICAL_DUPLICATE"));
  assert.strictEqual(dup.status, "self");
  const conflict = canonicalOf(
    pageRecord("https://example.com/a", ["https://example.com/a", "https://example.com/b"]),
    { "https://example.com/b": { type: "page", httpStatus: 200 } }
  );
  assert.ok(conflict.issues.some((i) => i.code === "CANONICAL_MULTIPLE"));
  assert.strictEqual(conflict.status, "conflicting");
});

test("flags a relative canonical value", () => {
  const out = canonicalOf(pageRecord("https://example.com/a", ["https://example.com/a"], ["/a"]));
  assert.ok(out.issues.some((i) => i.code === "CANONICAL_RELATIVE"));
});

test("flags a cross-domain canonical", () => {
  const out = canonicalOf(pageRecord("https://example.com/a", ["https://other.com/a"]));
  assert.strictEqual(out.status, "offsite");
  assert.strictEqual(out.issues[0].code, "CANONICAL_OFFSITE");
});

test("marks an unreachable canonical target as unverified, not broken", () => {
  const out = canonicalOf(pageRecord("https://example.com/a", ["https://example.com/unknown"]));
  assert.strictEqual(out.status, "unverified");
  assert.strictEqual(out.issues[0].code, "CANONICAL_UNVERIFIED");
});

test("detects a canonical chain", () => {
  const out = auditCanonical({
    record: pageRecord("https://example.com/a", ["https://example.com/b"]),
    toKey,
    site: SITE,
    lookupTarget: () => ({ type: "page", httpStatus: 200, noindex: false }),
    targetCanonicalOf: () => "https://example.com/c",
  });
  assert.ok(out.issues.some((i) => i.code === "CANONICAL_CHAIN"));
});

test("extracts raw and resolved canonical values from HTML", () => {
  const html = `<html><head>
    <link rel="canonical" href="/a/">
    <link rel="canonical" href="https://example.com/a">
  </head><body></body></html>`;
  const data = extractPageData(html, "https://example.com/a", {
    isInternal: (u) => siteKey(u.hostname) === SITE,
    normalize: (u) => normalizeUrl(u),
  });
  assert.strictEqual(data.canonicalRaw.length, 2);
  assert.strictEqual(data.canonicalRaw[0], "/a/");
  assert.strictEqual(data.canonicalUrls[0], "https://example.com/a/");
});

// ── Whole-analysis integration

test("analyzeTechnical produces canonical states and issues", () => {
  const records = [
    {
      url: "https://example.com/",
      httpStatus: 200,
      hasHtml: true,
      isRedirect: false,
      finalUrl: "https://example.com/",
      canonicalUrls: ["https://example.com/"],
      canonicalRaw: ["https://example.com/"],
      robotsMetas: [],
      internalLinks: ["https://example.com/a", "https://example.com/b"],
      rawInternalLinks: [],
      redirectChain: [],
    },
    {
      url: "https://example.com/a",
      httpStatus: 200,
      hasHtml: true,
      isRedirect: false,
      finalUrl: "https://example.com/a",
      canonicalUrls: ["https://example.com/b"],
      canonicalRaw: ["https://example.com/b"],
      robotsMetas: [],
      internalLinks: [],
      rawInternalLinks: [],
      redirectChain: [],
    },
    {
      url: "https://example.com/b",
      httpStatus: 404,
      hasHtml: false,
      isRedirect: false,
      finalUrl: "https://example.com/b",
      canonicalUrls: [],
      canonicalRaw: [],
      robotsMetas: [],
      internalLinks: [],
      rawInternalLinks: [],
      redirectChain: [],
    },
  ];
  const derived = analyzeTechnical(records, { websiteUrl: "https://example.com", primaryUrl: "https://example.com/" });
  assert.strictEqual(derived.get("https://example.com/").canonicalStatus, "self");
  const a = derived.get("https://example.com/a");
  assert.strictEqual(a.canonicalStatus, "error");
  assert.strictEqual(a.canonicalTarget, "https://example.com/b");
  assert.strictEqual(a.indexability, "not_indexable");
  assert.ok(a.issueCodes.includes("CANONICAL_TO_ERROR"));
  assert.strictEqual(derived.get("https://example.com/b").urlType, "client_error");
});

test("analyzeTechnical uses probe results for uncrawled canonical targets", () => {
  const records = [{
    url: "https://example.com/a",
    httpStatus: 200,
    hasHtml: true,
    isRedirect: false,
    finalUrl: "https://example.com/a",
    canonicalUrls: ["https://example.com/z"],
    canonicalRaw: ["https://example.com/z"],
    robotsMetas: [],
    internalLinks: [],
    rawInternalLinks: [],
    redirectChain: [],
  }];
  const probes = new Map([["https://example.com/z", { httpStatus: 410, isRedirect: false }]]);
  const derived = analyzeTechnical(records, { websiteUrl: "https://example.com", primaryUrl: "https://example.com/", probes });
  assert.strictEqual(derived.get("https://example.com/a").canonicalStatus, "error");
});

const failed = results.filter((r) => !r.ok);
for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.ok ? "" : ` — ${r.error}`}`);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);