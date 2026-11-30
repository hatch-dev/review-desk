const zlib = require("zlib");
const { fetchPage, normalizeUrl, siteKey, CRAWL_LIMITS } = require("./seoContentCrawler");

function envInt(name, fallback, min, max) {
  const n = parseInt(process.env[name], 10);
  if (Number.isNaN(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

const SITEMAP_LIMITS = {
  maxFiles: envInt("SEO_SITEMAP_MAX_FILES", 50, 1, 500),
  maxUrls: envInt("SEO_SITEMAP_MAX_URLS", 10000, 100, 100000),
  maxProbes: envInt("SEO_SITEMAP_MAX_PROBES", 100, 0, 1000),
  maxStoredEntries: envInt("SEO_SITEMAP_MAX_STORED_ENTRIES", 1000, 50, 10000),
  maxBytes: 10 * 1024 * 1024,
  timeoutMs: 15000,
  probeTimeoutMs: 10000,
  probeConcurrency: 4,
};

const DEFAULT_PATHS = [
  "/sitemap.xml",
  "/sitemap_index.xml",
  "/sitemap-index.xml",
  "/wp-sitemap.xml",
  "/sitemap.xml.gz",
];

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };

function decodeEntities(value) {
  return String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&(amp|lt|gt|quot|apos);/gi, (_, e) => ENTITIES[e.toLowerCase()])
    .trim();
}

function tagValue(block, tag) {
  const re = new RegExp(`<(?:[A-Za-z0-9_.-]+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:[A-Za-z0-9_.-]+:)?${tag}>`, "i");
  const m = re.exec(block);
  return m ? decodeEntities(m[1]) : null;
}

function blocks(text, tag) {
  const out = [];
  const re = new RegExp(`<(?:[A-Za-z0-9_.-]+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:[A-Za-z0-9_.-]+:)?${tag}>`, "gi");
  let m;
  while ((m = re.exec(text))) out.push(m[1]);
  return out;
}

// Parse sitemap or sitemap index XML
function parseSitemapXml(text) {
  const raw = String(text || "");
  const body = raw.replace(/<!--[\s\S]*?-->/g, "");
  if (!body.trim()) return { type: "empty", entries: [], error: "The sitemap file is empty" };
  if (!/<\s*(?:[A-Za-z0-9_.-]+:)?(?:urlset|sitemapindex)\b/i.test(body)) {
    const looksHtml = /<\s*html\b/i.test(body);
    return {
      type: "invalid",
      entries: [],
      error: looksHtml
        ? "The response is an HTML page, not sitemap XML"
        : "No <urlset> or <sitemapindex> root element was found",
    };
  }
  const isIndex = /<\s*(?:[A-Za-z0-9_.-]+:)?sitemapindex\b/i.test(body);
  const tag = isIndex ? "sitemap" : "url";
  const entries = [];
  for (const block of blocks(body, tag)) {
    const loc = tagValue(block, "loc");
    entries.push({
      loc: loc == null ? "" : loc,
      lastmod: tagValue(block, "lastmod"),
      changefreq: tagValue(block, "changefreq"),
      priority: tagValue(block, "priority"),
    });
  }
  if (!entries.length) {
    const orphanLocs = [];
    const re = /<(?:[A-Za-z0-9_.-]+:)?loc\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_.-]+:)?loc>/gi;
    let m;
    while ((m = re.exec(body))) orphanLocs.push({ loc: decodeEntities(m[1]), lastmod: null, changefreq: null, priority: null });
    if (orphanLocs.length) {
      return { type: isIndex ? "index" : "urlset", entries: orphanLocs, error: null, malformedStructure: true };
    }
    return { type: isIndex ? "index" : "urlset", entries: [], error: "The sitemap contains no <loc> entries" };
  }
  return { type: isIndex ? "index" : "urlset", entries, error: null };
}

function isGzip(buffer, url, contentType) {
  if (buffer && buffer.length > 2 && buffer[0] === 0x1f && buffer[1] === 0x8b) return true;
  if (/\.gz(?:$|\?)/i.test(url)) return true;
  return /gzip/i.test(contentType || "");
}

async function fetchSitemapFile(url, guard) {
  let res;
  try {
    res = await fetchPage(url, {
      guard,
      timeoutMs: SITEMAP_LIMITS.timeoutMs,
      maxBytes: SITEMAP_LIMITS.maxBytes,
      accept: "application/xml,text/xml,application/gzip;q=0.8,*/*;q=0.5",
      readBody: true,
    });
  } catch (err) {
    return { url, httpStatus: null, error: err.message, text: null, redirectChain: [] };
  }
  const chain = res.redirectChain || [];
  const out = {
    url,
    finalUrl: res.finalUrl || null,
    httpStatus: chain.length ? chain[0].status : res.status ?? null,
    finalStatus: res.status ?? null,
    contentType: res.contentType || null,
    redirectChain: chain,
    error: res.error || null,
    text: null,
  };
  if (res.status == null || res.status >= 400) return out;
  let text = res.html || "";
  if (isGzip(res.buffer, res.finalUrl || url, res.contentType)) {
    if (!res.buffer) {
      out.error = "Compressed sitemap could not be read";
      return out;
    }
    try {
      text = zlib.gunzipSync(res.buffer).toString("utf8");
    } catch (err) {
      out.error = `Compressed sitemap could not be decompressed: ${err.message}`;
      return out;
    }
  }
  out.text = text;
  return out;
}

async function probeUrls(urls, guard, limit) {
  const results = new Map();
  const queue = urls.slice(0, limit);
  let index = 0;
  const workers = Array.from({ length: Math.min(SITEMAP_LIMITS.probeConcurrency, queue.length || 1) }, async () => {
    for (;;) {
      const i = index;
      index += 1;
      if (i >= queue.length) return;
      const url = queue[i];
      let res;
      try {
        res = await fetchPage(url, {
          guard,
          timeoutMs: SITEMAP_LIMITS.probeTimeoutMs,
          maxBytes: 256 * 1024,
          accept: "text/html,application/xhtml+xml",
        });
      } catch (err) {
        results.set(url, { httpStatus: null, finalUrl: null, finalStatus: null, isRedirect: false, error: err.message });
        continue;
      }
      const chain = res.redirectChain || [];
      const finalKey = res.finalUrl ? normalizeUrl(res.finalUrl) : null;
      results.set(url, {
        httpStatus: chain.length ? chain[0].status : res.status ?? null,
        finalStatus: res.status ?? null,
        finalUrl: finalKey || res.finalUrl || null,
        isRedirect: Boolean(chain.length && finalKey !== url),
        error: res.error || null,
      });
    }
  });
  await Promise.all(workers);
  return results;
}

function classifyEntry(entry, ctx) {
  const { site, crawled, probes, robotsCheck } = ctx;
  const loc = String(entry.loc || "").trim();
  if (!loc) {
    return { state: "invalid", detail: "The <loc> element is empty", normalized: null };
  }
  let parsed;
  try {
    parsed = new URL(loc);
  } catch {
    return { state: "invalid", detail: "Not a valid absolute URL", normalized: null };
  }
  if (!/^https?:$/.test(parsed.protocol)) {
    return { state: "invalid", detail: `Unsupported protocol "${parsed.protocol.replace(":", "")}"`, normalized: null };
  }
  if (loc.length > CRAWL_LIMITS.maxUrlLength) {
    return { state: "invalid", detail: `URL is longer than ${CRAWL_LIMITS.maxUrlLength} characters`, normalized: null };
  }
  const normalized = normalizeUrl(parsed.toString());
  if (!normalized) {
    return { state: "invalid", detail: "URL could not be normalised", normalized: null };
  }
  if (siteKey(parsed.hostname) !== site) {
    return { state: "offsite", detail: `Points to another domain (${parsed.hostname})`, normalized };
  }

  const record = crawled.get(normalized);
  if (record) {
    if (record.urlType === "redirect") {
      return { state: "redirect", detail: `Redirects to ${record.finalUrl || "another URL"}`, normalized, httpStatus: record.httpStatus, finalUrl: record.finalUrl, inCrawl: true };
    }
    if (record.urlType === "client_error") {
      return { state: "broken", detail: `Returns HTTP ${record.httpStatus}`, normalized, httpStatus: record.httpStatus, inCrawl: true };
    }
    if (record.urlType === "server_error") {
      return { state: "server_error", detail: `Returns HTTP ${record.httpStatus}`, normalized, httpStatus: record.httpStatus, inCrawl: true };
    }
    if (record.urlType === "failed") {
      return { state: "failed", detail: record.fetchError || "Could not be fetched", normalized, inCrawl: true };
    }
    if (record.urlType === "blocked") {
      return { state: "blocked", detail: "Blocked by robots.txt", normalized, inCrawl: true };
    }
    if (record.noindex) {
      return { state: "noindex", detail: "Page is marked noindex", normalized, httpStatus: record.httpStatus, inCrawl: true };
    }
    return { state: "ok", detail: null, normalized, httpStatus: record.httpStatus, inCrawl: true };
  }

  if (robotsCheck && !robotsCheck(normalized)) {
    return { state: "blocked", detail: "Blocked by robots.txt", normalized, inCrawl: false };
  }

  const probe = probes.get(normalized);
  if (probe) {
    if (probe.httpStatus == null) {
      return { state: "failed", detail: probe.error || "No response", normalized, inCrawl: false };
    }
    if (probe.isRedirect) {
      return { state: "redirect", detail: `Redirects to ${probe.finalUrl || "another URL"}`, normalized, httpStatus: probe.httpStatus, finalUrl: probe.finalUrl, inCrawl: false };
    }
    if (probe.httpStatus >= 500) {
      return { state: "server_error", detail: `Returns HTTP ${probe.httpStatus}`, normalized, httpStatus: probe.httpStatus, inCrawl: false };
    }
    if (probe.httpStatus >= 400) {
      return { state: "broken", detail: `Returns HTTP ${probe.httpStatus}`, normalized, httpStatus: probe.httpStatus, inCrawl: false };
    }
    return { state: "not_crawled", detail: `Returns HTTP ${probe.httpStatus} but was not reached by the crawl`, normalized, httpStatus: probe.httpStatus, inCrawl: false };
  }

  return { state: "unchecked", detail: "Not reached by the crawl and not checked", normalized, inCrawl: false };
}

function issue(code, severity, title, description, recommendation, data = null) {
  return { code, severity, title, description, recommendation, data };
}

function preview(list, max = 3) {
  const shown = list.slice(0, max).join(", ");
  return list.length > max ? `${shown} and ${list.length - max} more` : shown;
}

// Discover, parse and verify sitemaps
async function auditSitemaps({ origin, guard, declaredSitemaps = [], crawledUrls = new Map(), robotsCheck = null, site }) {
  const seenFiles = new Set();
  const files = [];
  const entries = [];
  const duplicates = new Map();
  const queue = [];

  const declared = [];
  for (const raw of declaredSitemaps) {
    const value = String(raw || "").trim();
    if (!value) continue;
    let parsed = null;
    try { parsed = new URL(value); } catch { parsed = null; }
    if (!parsed || !/^https?:$/.test(parsed.protocol)) {
      files.push({
        url: value.slice(0, 500), source: "robots.txt", state: "invalid", type: null, httpStatus: null,
        urlCount: 0, error: "The Sitemap declaration in robots.txt is not a valid absolute URL", parent: null,
      });
      continue;
    }
    declared.push(parsed.toString());
  }

  for (const url of declared) queue.push({ url, source: "robots.txt", parent: null });
  for (const path of DEFAULT_PATHS) queue.push({ url: `${origin.replace(/\/$/, "")}${path}`, source: "default location", parent: null });

  let fetchedFiles = 0;
  while (queue.length && fetchedFiles < SITEMAP_LIMITS.maxFiles) {
    const item = queue.shift();
    const key = normalizeUrl(item.url) || item.url;
    if (seenFiles.has(key)) continue;
    seenFiles.add(key);
    const isDefaultProbe = item.source === "default location";
    if (isDefaultProbe && files.some((f) => f.state === "ok" && f.source === "robots.txt")) {
      // Still probe defaults so unreferenced sitemaps are reported
    }
    fetchedFiles += 1;
    const res = await fetchSitemapFile(item.url, guard);
    const file = {
      url: item.url,
      source: item.source,
      parent: item.parent,
      httpStatus: res.httpStatus,
      finalUrl: res.finalUrl || null,
      finalStatus: res.finalStatus ?? null,
      contentType: res.contentType || null,
      redirects: (res.redirectChain || []).length,
      state: "ok",
      type: null,
      urlCount: 0,
      error: null,
    };
    if (res.httpStatus == null) {
      file.state = isDefaultProbe ? "absent" : "unreachable";
      file.error = res.error || "No response";
    } else if (res.finalStatus === 404 || res.finalStatus === 410) {
      file.state = isDefaultProbe ? "absent" : "missing";
      file.error = `HTTP ${res.finalStatus}`;
    } else if (res.finalStatus >= 400) {
      file.state = "error";
      file.error = `HTTP ${res.finalStatus}`;
    } else if (res.error) {
      file.state = "error";
      file.error = res.error;
    } else {
      const parsed = parseSitemapXml(res.text || "");
      file.type = parsed.type;
      if (parsed.type === "invalid" || parsed.type === "empty") {
        file.state = isDefaultProbe && parsed.type === "invalid" ? "absent" : "invalid";
        file.error = parsed.error;
      } else {
        file.state = "ok";
        file.malformedStructure = Boolean(parsed.malformedStructure);
        file.urlCount = parsed.entries.length;
        if (parsed.error) file.error = parsed.error;
        if (parsed.type === "index") {
          for (const entry of parsed.entries) {
            const child = String(entry.loc || "").trim();
            if (!child) continue;
            queue.push({ url: child, source: "sitemap index", parent: item.url });
          }
        } else {
          for (const entry of parsed.entries) {
            if (entries.length >= SITEMAP_LIMITS.maxUrls) break;
            entries.push({ ...entry, sitemapUrl: item.url });
          }
        }
      }
    }
    files.push(file);
  }

  const truncatedFiles = queue.length > 0;
  const okFiles = files.filter((f) => f.state === "ok");
  const indexFiles = okFiles.filter((f) => f.type === "index");
  const urlFiles = okFiles.filter((f) => f.type === "urlset");

  const firstPass = new Map();
  for (const entry of entries) {
    const loc = String(entry.loc || "").trim();
    const normalized = loc ? normalizeUrl(loc) : null;
    const dedupeKey = normalized || loc;
    if (!dedupeKey) continue;
    if (firstPass.has(dedupeKey)) {
      const existing = duplicates.get(dedupeKey) || { count: 1, sitemaps: new Set([firstPass.get(dedupeKey)]) };
      existing.count += 1;
      existing.sitemaps.add(entry.sitemapUrl);
      duplicates.set(dedupeKey, existing);
    } else {
      firstPass.set(dedupeKey, entry.sitemapUrl);
    }
  }

  const uniqueEntries = [];
  const seenUnique = new Set();
  for (const entry of entries) {
    const loc = String(entry.loc || "").trim();
    const normalized = loc ? normalizeUrl(loc) : null;
    const dedupeKey = normalized || loc || `#${uniqueEntries.length}`;
    if (seenUnique.has(dedupeKey)) continue;
    seenUnique.add(dedupeKey);
    uniqueEntries.push(entry);
  }

  const needProbe = [];
  for (const entry of uniqueEntries) {
    const loc = String(entry.loc || "").trim();
    const normalized = loc ? normalizeUrl(loc) : null;
    if (!normalized) continue;
    let host = null;
    try { host = siteKey(new URL(normalized).hostname); } catch { host = null; }
    if (host !== site) continue;
    if (crawledUrls.has(normalized)) continue;
    if (robotsCheck && !robotsCheck(normalized)) continue;
    needProbe.push(normalized);
  }
  const probes = await probeUrls(needProbe, guard, SITEMAP_LIMITS.maxProbes);

  const counts = {
    totalEntries: entries.length,
    uniqueEntries: uniqueEntries.length,
    duplicates: entries.length - uniqueEntries.length,
    invalid: 0,
    offsite: 0,
    broken: 0,
    serverErrors: 0,
    redirects: 0,
    blocked: 0,
    noindex: 0,
    failed: 0,
    ok: 0,
    notCrawled: 0,
    unchecked: 0,
    inCrawl: 0,
  };

  const classified = [];
  const ctx = { site, crawled: crawledUrls, probes, robotsCheck };
  for (const entry of uniqueEntries) {
    const result = classifyEntry(entry, ctx);
    const dedupeKey = result.normalized || String(entry.loc || "").trim();
    const dup = duplicates.get(dedupeKey);
    const row = {
      sitemapUrl: entry.sitemapUrl,
      loc: String(entry.loc || "").slice(0, 2000),
      normalizedUrl: result.normalized,
      state: result.state,
      httpStatus: result.httpStatus ?? null,
      finalUrl: result.finalUrl || null,
      detail: result.detail || null,
      inCrawl: Boolean(result.inCrawl),
      occurrences: dup ? dup.count : 1,
      lastmod: entry.lastmod || null,
    };
    classified.push(row);
    if (row.inCrawl) counts.inCrawl += 1;
    if (result.state === "invalid") counts.invalid += 1;
    else if (result.state === "offsite") counts.offsite += 1;
    else if (result.state === "broken") counts.broken += 1;
    else if (result.state === "server_error") counts.serverErrors += 1;
    else if (result.state === "redirect") counts.redirects += 1;
    else if (result.state === "blocked") counts.blocked += 1;
    else if (result.state === "noindex") counts.noindex += 1;
    else if (result.state === "failed") counts.failed += 1;
    else if (result.state === "not_crawled") counts.notCrawled += 1;
    else if (result.state === "unchecked") counts.unchecked += 1;
    else counts.ok += 1;
  }

  const sitemapKeys = new Set(classified.map((c) => c.normalizedUrl).filter(Boolean));
  const missingFromSitemap = [];
  for (const [url, record] of crawledUrls) {
    if (record.urlType !== "page") continue;
    if (record.noindex) continue;
    if (sitemapKeys.has(url)) continue;
    if (missingFromSitemap.length < 200) missingFromSitemap.push(url);
  }
  let crawledNotInSitemap = 0;
  for (const [url, record] of crawledUrls) {
    if (record.urlType !== "page" || record.noindex) continue;
    if (!sitemapKeys.has(url)) crawledNotInSitemap += 1;
  }

  const issues = [];
  const anySitemap = okFiles.length > 0;
  if (!anySitemap) {
    issues.push(issue(
      "SITEMAP_MISSING",
      "warning",
      "No sitemap.xml found",
      `No valid sitemap was found at the declared or default locations (${DEFAULT_PATHS.join(", ")}).`,
      "Publish a sitemap.xml and declare it in robots.txt."
    ));
  } else {
    if (!declared.length) {
      issues.push(issue(
        "SITEMAP_NOT_DECLARED",
        "notice",
        "Sitemap is not declared in robots.txt",
        `${okFiles.length} sitemap file(s) were found, but robots.txt does not declare any of them.`,
        "Add a Sitemap: line to robots.txt."
      ));
    }
    const badFiles = files.filter((f) => ["invalid", "error", "unreachable", "missing"].includes(f.state));
    if (badFiles.length) {
      issues.push(issue(
        "SITEMAP_FILE_PROBLEM",
        "warning",
        "Some sitemap files could not be used",
        `${badFiles.length} sitemap file(s) failed: ${preview(badFiles.map((f) => `${f.url} (${f.error || f.state})`))}.`,
        "Fix or remove these sitemap files so crawlers can read every listed URL.",
        { files: badFiles.slice(0, 20).map((f) => ({ url: f.url, state: f.state, error: f.error })) }
      ));
    }
    const redirectedFiles = files.filter((f) => f.state === "ok" && f.redirects > 0);
    if (redirectedFiles.length) {
      issues.push(issue(
        "SITEMAP_FILE_REDIRECT",
        "notice",
        "Sitemap file redirects",
        `${redirectedFiles.length} sitemap file(s) redirect before returning XML: ${preview(redirectedFiles.map((f) => f.url))}.`,
        "Declare and link the final sitemap URL directly."
      ));
    }
    if (counts.duplicates) {
      issues.push(issue(
        "SITEMAP_DUPLICATE_URLS",
        "warning",
        "Duplicate URLs in sitemap",
        `${counts.duplicates} duplicate entr(ies) were found across ${urlFiles.length} sitemap file(s).`,
        "List each URL only once across all sitemap files.",
        { duplicates: counts.duplicates }
      ));
    }
    if (counts.invalid) {
      issues.push(issue(
        "SITEMAP_INVALID_URLS",
        "warning",
        "Invalid URLs in sitemap",
        `${counts.invalid} entr(ies) are not valid absolute http(s) URLs.`,
        "Remove or correct these <loc> values.",
        { invalid: counts.invalid }
      ));
    }
    if (counts.offsite) {
      issues.push(issue(
        "SITEMAP_OFFSITE_URLS",
        "notice",
        "Sitemap lists URLs on another domain",
        `${counts.offsite} entr(ies) point to a different domain.`,
        "A sitemap should normally only list URLs of the same site."
      ));
    }
    if (counts.broken || counts.serverErrors || counts.failed) {
      issues.push(issue(
        "SITEMAP_ERROR_URLS",
        "critical",
        "Sitemap lists URLs that return errors",
        `${counts.broken} URL(s) return 4xx, ${counts.serverErrors} return 5xx and ${counts.failed} did not respond.`,
        "Remove dead URLs from the sitemap or restore the pages.",
        { broken: counts.broken, serverErrors: counts.serverErrors, failed: counts.failed }
      ));
    }
    if (counts.redirects) {
      issues.push(issue(
        "SITEMAP_REDIRECT_URLS",
        "warning",
        "Sitemap lists redirecting URLs",
        `${counts.redirects} URL(s) in the sitemap redirect to another URL.`,
        "List the final destination URLs in the sitemap.",
        { redirects: counts.redirects }
      ));
    }
    if (counts.blocked) {
      issues.push(issue(
        "SITEMAP_BLOCKED_URLS",
        "warning",
        "Sitemap lists URLs blocked by robots.txt",
        `${counts.blocked} URL(s) in the sitemap are disallowed in robots.txt.`,
        "Either allow these URLs in robots.txt or remove them from the sitemap.",
        { blocked: counts.blocked }
      ));
    }
    if (counts.noindex) {
      issues.push(issue(
        "SITEMAP_NOINDEX_URLS",
        "warning",
        "Sitemap lists noindex URLs",
        `${counts.noindex} URL(s) in the sitemap are marked noindex.`,
        "Remove noindex pages from the sitemap.",
        { noindex: counts.noindex }
      ));
    }
    if (crawledNotInSitemap) {
      issues.push(issue(
        "SITEMAP_MISSING_PAGES",
        "notice",
        "Crawled pages are not in the sitemap",
        `${crawledNotInSitemap} indexable crawled page(s) are not listed in any sitemap.`,
        "Add the missing pages to the sitemap if they should be indexed.",
        { missing: crawledNotInSitemap }
      ));
    }
    if (counts.unchecked) {
      issues.push(issue(
        "SITEMAP_UNCHECKED_URLS",
        "notice",
        "Some sitemap URLs were not verified",
        `${counts.unchecked} sitemap URL(s) were neither crawled nor checked because of the ${SITEMAP_LIMITS.maxProbes}-URL verification limit.`,
        "Re-run the crawl with a higher page limit to verify more sitemap URLs."
      ));
    }
    if (entries.length >= SITEMAP_LIMITS.maxUrls) {
      issues.push(issue(
        "SITEMAP_TRUNCATED",
        "notice",
        "Sitemap parsing stopped at the URL limit",
        `Only the first ${SITEMAP_LIMITS.maxUrls} sitemap URLs were read.`,
        "Counts above cover the parsed URLs only."
      ));
    }
    if (truncatedFiles) {
      issues.push(issue(
        "SITEMAP_FILE_LIMIT",
        "notice",
        "Sitemap file limit reached",
        `Parsing stopped after ${SITEMAP_LIMITS.maxFiles} sitemap files.`,
        "Counts above cover the parsed sitemap files only."
      ));
    }
  }

  const problemStates = new Set(["invalid", "offsite", "broken", "server_error", "redirect", "blocked", "noindex", "failed", "not_crawled"]);
  const storedEntries = classified
    .filter((c) => problemStates.has(c.state) || c.occurrences > 1)
    .slice(0, SITEMAP_LIMITS.maxStoredEntries);

  return {
    state: anySitemap ? "found" : "missing",
    files,
    fileCount: files.length,
    okFileCount: okFiles.length,
    indexFileCount: indexFiles.length,
    urlFileCount: urlFiles.length,
    declaredCount: declared.length,
    counts,
    entries: classified,
    storedEntries,
    missingFromSitemap,
    crawledNotInSitemap,
    probedCount: probes.size,
    truncatedFiles,
    limits: SITEMAP_LIMITS,
    issues,
  };
}

module.exports = {
  DEFAULT_PATHS,
  SITEMAP_LIMITS,
  auditSitemaps,
  classifyEntry,
  decodeEntities,
  parseSitemapXml,
};