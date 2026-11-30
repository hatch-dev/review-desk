const dns = require("dns").promises;
const net = require("net");
const { extractPageData } = require("./seoContentExtract");

function envInt(name, fallback, min, max) {
  const n = parseInt(process.env[name], 10);
  if (Number.isNaN(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

const CRAWL_LIMITS = {
  maxPages: envInt("SEO_CONTENT_MAX_PAGES", 200, 1, 1000),
  concurrency: envInt("SEO_CONTENT_CONCURRENCY", 4, 1, 10),
  timeoutMs: envInt("SEO_CONTENT_TIMEOUT_MS", 15000, 3000, 60000),
  maxBytes: envInt("SEO_CONTENT_MAX_BYTES", 3 * 1024 * 1024, 100000, 10 * 1024 * 1024),
  maxRedirects: 5,
  maxDepth: envInt("SEO_CONTENT_MAX_DEPTH", 10, 1, 50),
  maxLinksPerPage: 1000,
  maxDurationMs: envInt("SEO_CONTENT_MAX_DURATION_MS", 20 * 60 * 1000, 60000, 2 * 60 * 60 * 1000),
  maxUrlLength: 2048,
};

const USER_AGENT = "ReviewDeskContentAudit/1.0 (+https://cloud.hatch2web.com)";
const ALLOWED_PORTS = new Set(["", "80", "443", "8080", "8443"]);

const BINARY_EXTENSIONS = new Set([
  "jpg", "jpeg", "png", "gif", "webp", "avif", "svg", "bmp", "ico", "tif", "tiff", "heic",
  "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp", "rtf", "csv",
  "zip", "rar", "7z", "gz", "tgz", "tar", "bz2", "xz", "dmg", "exe", "msi", "apk", "iso", "bin",
  "mp4", "m4v", "mov", "avi", "wmv", "flv", "webm", "mkv", "mpeg", "mpg", "3gp",
  "mp3", "wav", "ogg", "m4a", "aac", "flac", "wma",
  "css", "js", "mjs", "json", "xml", "rss", "atom", "txt", "map",
  "woff", "woff2", "ttf", "otf", "eot", "swf",
]);

const TRACKING_PARAMS = new Set([
  "gclid", "gclsrc", "dclid", "fbclid", "msclkid", "yclid", "twclid", "ttclid", "li_fat_id",
  "mc_cid", "mc_eid", "_ga", "_gl", "_hsenc", "_hsmi", "hsctatracking", "igshid", "srsltid",
  "ref_src", "ref_url", "wbraid", "gbraid", "oly_anon_id", "oly_enc_id", "vero_id", "mkt_tok",
]);

function crawlError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

// Private or reserved IP check
function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const p = ip.split(".").map(Number);
    const [a, b] = p;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0 && (p[2] === 0 || p[2] === 2)) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a === 198 && b === 51 && p[2] === 100) return true;
    if (a === 203 && b === 0 && p[2] === 113) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase().split("%")[0];
    if (v === "::" || v === "::1") return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
    if (mapped) return isPrivateIp(mapped[1]);
    if (/^::ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(v)) {
      const parts = v.split(":").slice(-2).map((h) => parseInt(h, 16));
      return isPrivateIp(`${parts[0] >> 8}.${parts[0] & 255}.${parts[1] >> 8}.${parts[1] & 255}`);
    }
    const first = parseInt(v.split(":")[0] || "0", 16);
    if ((first & 0xfe00) === 0xfc00) return true;
    if ((first & 0xffc0) === 0xfe80) return true;
    if ((first & 0xffc0) === 0xfec0) return true;
    if ((first & 0xff00) === 0xff00) return true;
    if (v.startsWith("64:ff9b:")) return true;
    if (v.startsWith("2001:db8:") || v.startsWith("2001:0db8:")) return true;
    if (v.startsWith("2002:")) return true;
    return false;
  }
  return true;
}

function createUrlGuard({ allowPrivateNetwork = false } = {}) {
  const cache = new Map();
  return async function assertPublicUrl(urlObj) {
    if (!/^https?:$/.test(urlObj.protocol)) throw crawlError("UNSUPPORTED_PROTOCOL", "Only http and https URLs can be crawled");
    if (urlObj.username || urlObj.password) throw crawlError("CREDENTIALS_IN_URL", "URLs with credentials are not allowed");
    if (!ALLOWED_PORTS.has(urlObj.port)) throw crawlError("PORT_NOT_ALLOWED", `Port ${urlObj.port} is not allowed`);
    if (allowPrivateNetwork) return;
    const host = urlObj.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
      throw crawlError("PRIVATE_TARGET", "Private or local network targets are not allowed");
    }
    if (net.isIP(host)) {
      if (isPrivateIp(host)) throw crawlError("PRIVATE_TARGET", "Private or local network targets are not allowed");
      return;
    }
    if (!host.includes(".")) throw crawlError("INVALID_HOST", "Website host is not a public domain");
    let verdict = cache.get(host);
    if (!verdict) {
      verdict = dns.lookup(host, { all: true, verbatim: true })
        .then((addrs) => {
          if (!addrs.length) throw crawlError("DNS_FAILED", `Could not resolve ${host}`);
          if (addrs.some((a) => isPrivateIp(a.address))) {
            throw crawlError("PRIVATE_TARGET", "Website resolves to a private network address");
          }
        })
        .catch((err) => {
          if (err.code === "PRIVATE_TARGET" || err.code === "DNS_FAILED") throw err;
          throw crawlError("DNS_FAILED", `Could not resolve ${host}`);
        });
      cache.set(host, verdict);
    }
    await verdict;
  };
}

function siteKey(hostname) {
  return (hostname || "").toLowerCase().replace(/^www\./, "");
}

function hasBinaryExtension(pathname) {
  const last = pathname.split("/").pop() || "";
  const dot = last.lastIndexOf(".");
  if (dot <= 0) return false;
  return BINARY_EXTENSIONS.has(last.slice(dot + 1).toLowerCase());
}

// Canonical crawl key for URL
function normalizeUrl(input, base) {
  let u;
  try {
    u = input instanceof URL ? new URL(input.toString()) : new URL(String(input).trim(), base);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol)) return null;
  if (u.username || u.password) return null;
  u.hash = "";
  u.hostname = u.hostname.toLowerCase().replace(/\.$/, "");
  if ((u.protocol === "http:" && u.port === "80") || (u.protocol === "https:" && u.port === "443")) u.port = "";
  u.pathname = (u.pathname || "/").replace(/\/{2,}/g, "/").replace(/(.)\/+$/, "$1") || "/";
  const kept = [];
  for (const [k, v] of u.searchParams) {
    const key = k.toLowerCase();
    if (key.startsWith("utm_") || TRACKING_PARAMS.has(key)) continue;
    kept.push([k, v]);
  }
  kept.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  u.search = kept.length ? `?${new URLSearchParams(kept).toString()}` : "";
  const out = u.toString();
  return out.length > CRAWL_LIMITS.maxUrlLength ? null : out;
}

// Map www/scheme variants to primary
function sameSiteNormalizer(site, primary) {
  return (input) => {
    let u;
    try {
      u = input instanceof URL ? new URL(input.toString()) : new URL(String(input));
    } catch {
      return null;
    }
    if (/^https?:$/.test(u.protocol) && siteKey(u.hostname) === site) {
      u.protocol = primary.protocol;
      u.hostname = primary.hostname;
      u.port = primary.port;
    }
    return normalizeUrl(u);
  };
}

async function readLimitedBody(res, maxBytes) {
  const declared = parseInt(res.headers.get("content-length") || "", 10);
  if (!Number.isNaN(declared) && declared > maxBytes) {
    try { await res.body?.cancel(); } catch { }
    return { text: "", buffer: null, truncated: true, tooLarge: true };
  }
  if (!res.body) return { text: "", buffer: null, truncated: false, tooLarge: false };
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      chunks.push(value.subarray(0, value.byteLength - (total - maxBytes)));
      truncated = true;
      try { await reader.cancel(); } catch { }
      break;
    }
    chunks.push(value);
  }
  const buffer = Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)));
  const charsetMatch = /charset\s*=\s*["']?([\w-]+)/i.exec(res.headers.get("content-type") || "");
  let decoder;
  try {
    decoder = new TextDecoder(charsetMatch ? charsetMatch[1] : "utf-8");
  } catch {
    decoder = new TextDecoder("utf-8");
  }
  return { text: decoder.decode(buffer), buffer, truncated, tooLarge: false };
}

async function discardBody(res) {
  try { await res.body?.cancel(); } catch { }
}

// Safe fetch, never throws
async function fetchPage(url, { guard, timeoutMs, maxBytes, maxRedirects = CRAWL_LIMITS.maxRedirects, accept = "text/html,application/xhtml+xml", canFollow = null, readBody = false }) {
  const started = Date.now();
  const chain = [];
  let current = url;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const urlObj = new URL(current);
      await guard(urlObj);
      const res = await fetch(current, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": USER_AGENT,
          Accept: accept,
          "Accept-Language": "en;q=0.9,*;q=0.5",
        },
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        await discardBody(res);
        let next;
        try {
          next = new URL(res.headers.get("location"), current).toString();
        } catch {
          return { ok: false, url, finalUrl: current, status: res.status, redirectChain: chain, errorCode: "BAD_REDIRECT", error: "Redirect location is invalid", responseTimeMs: Date.now() - started };
        }
        chain.push({ from: current, to: next, status: res.status });
        if (chain.some((c, i) => i < chain.length - 1 && c.from === next)) {
          return { ok: false, url, finalUrl: next, status: res.status, redirectChain: chain, errorCode: "REDIRECT_LOOP", error: "Redirect loop detected", responseTimeMs: Date.now() - started };
        }
        if (canFollow && !canFollow(new URL(next))) {
          return { ok: false, url, finalUrl: next, status: res.status, offSite: true, redirectChain: chain, responseTimeMs: Date.now() - started };
        }
        current = next;
        continue;
      }
      const contentType = (res.headers.get("content-type") || "").toLowerCase();
      const isHtml = contentType.includes("text/html") || contentType.includes("application/xhtml+xml");
      const wantsText = readBody || accept.startsWith("text/plain");
      let body = { text: "", buffer: null, truncated: false, tooLarge: false };
      if ((isHtml || wantsText) && res.status < 400) body = await readLimitedBody(res, maxBytes);
      else await discardBody(res);
      return {
        ok: res.status >= 200 && res.status < 300,
        url,
        finalUrl: current,
        status: res.status,
        contentType,
        xRobotsTag: res.headers.get("x-robots-tag"),
        isHtml,
        html: body.text,
        buffer: body.buffer,
        truncated: body.truncated,
        tooLarge: body.tooLarge,
        redirectChain: chain,
        responseTimeMs: Date.now() - started,
      };
    }
    return { ok: false, url, finalUrl: current, status: null, redirectChain: chain, errorCode: "TOO_MANY_REDIRECTS", error: "Too many redirects", responseTimeMs: Date.now() - started };
  } catch (err) {
    const aborted = err.name === "AbortError" || controller.signal.aborted;
    return {
      ok: false,
      url,
      finalUrl: current,
      status: null,
      redirectChain: chain,
      errorCode: aborted ? "TIMEOUT" : err.code || "FETCH_FAILED",
      error: aborted ? `Request timed out after ${Math.round(timeoutMs / 1000)}s` : (err.code === "PRIVATE_TARGET" || err.code === "DNS_FAILED" || err.code === "PORT_NOT_ALLOWED" ? err.message : `Request failed: ${err.cause?.code || err.message}`),
      responseTimeMs: Date.now() - started,
    };
  } finally {
    clearTimeout(timer);
  }
}

// Minimal robots.txt parser
function parseRobots(text) {
  const groups = [];
  let current = null;
  let lastWasAgent = false;
  for (const rawLine of String(text || "").split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const field = m[1].toLowerCase();
    const value = m[2].trim();
    if (field === "user-agent") {
      if (!lastWasAgent || !current) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if ((field === "allow" || field === "disallow") && current) {
      lastWasAgent = false;
      if (field === "disallow" && !value) continue;
      current.rules.push({ allow: field === "allow", path: value });
    } else {
      lastWasAgent = false;
    }
  }
  const token = "reviewdeskcontentaudit";
  const specific = groups.filter((g) => g.agents.some((a) => a !== "*" && token.includes(a)));
  const chosen = specific.length ? specific : groups.filter((g) => g.agents.includes("*"));
  const rules = chosen.flatMap((g) => g.rules).map((r) => {
    const escaped = r.path.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
    const anchored = escaped.endsWith("\\$") ? `${escaped.slice(0, -2)}$` : escaped;
    return { allow: r.allow, length: r.path.length, re: new RegExp(`^${anchored}`) };
  });
  return function isAllowed(urlObj) {
    const target = `${urlObj.pathname}${urlObj.search}`;
    let best = null;
    for (const r of rules) {
      if (!r.re.test(target)) continue;
      if (!best || r.length > best.length || (r.length === best.length && r.allow)) best = r;
    }
    return !best || best.allow;
  };
}

async function loadRobots(origin, guard) {
  const res = await fetchPage(`${origin}/robots.txt`, {
    guard, timeoutMs: 8000, maxBytes: 500 * 1024, accept: "text/plain,*/*;q=0.5",
  });
  if (!res.ok || !res.html) return () => true;
  return parseRobots(res.html);
}

function describeFailure(result) {
  if (result.error) return result.error;
  if (result.status >= 400) return `HTTP ${result.status}`;
  return `Unexpected HTTP ${result.status}`;
}

// Classify fetch into page record
function buildRecord(item, result, { toKey, isInternal, maxLinks }) {
  const base = summarizeFetch(result);
  const chain = result.redirectChain || [];
  const finalKey = result.finalUrl ? toKey(result.finalUrl) : null;
  const redirected = Boolean(finalKey && finalKey !== item.url);
  const firstStatus = chain.length ? chain[0].status : result.status ?? null;
  const record = {
    ...base,
    url: item.url,
    depth: item.depth,
    finalStatus: result.status ?? null,
    isRedirect: redirected,
    isHtml: result.isHtml !== false,
    truncated: Boolean(result.truncated),
    extracted: null,
    kind: "error",
    errorReason: null,
    skip: false,
    finalKey,
  };
  const failed = result.status == null || result.status >= 400;
  if (redirected) {
    record.httpStatus = firstStatus;
    if (failed) {
      record.errorReason = result.status == null
        ? `Redirect failed: ${describeFailure(result)}`
        : `Redirect ends in HTTP ${result.status}`;
      return record;
    }
    let finalObj = null;
    try { finalObj = new URL(finalKey); } catch { finalObj = null; }
    const offSite = !finalObj || !isInternal(finalObj);
    if (!offSite && result.isHtml === false) {
      record.skip = true;
      return record;
    }
    record.kind = "redirect";
    record.errorReason = offSite ? "Redirects to another domain" : null;
    if (result.offSite) record.finalStatus = null;
    return record;
  }
  record.httpStatus = result.status ?? null;
  if (failed) {
    record.errorReason = describeFailure(result);
    return record;
  }
  if (result.isHtml === false) {
    record.skip = true;
    return record;
  }
  if (result.status !== 200) {
    record.errorReason = describeFailure(result);
    return record;
  }
  if (result.tooLarge) {
    record.errorReason = "Page is larger than the size limit";
    return record;
  }
  const extracted = extractPageData(result.html || "", result.finalUrl || item.url, { isInternal, normalize: toKey });
  extracted.internalLinks = extracted.internalLinks.slice(0, maxLinks);
  extracted.externalLinks = extracted.externalLinks.slice(0, maxLinks);
  record.extracted = extracted;
  record.kind = "content";
  return record;
}

function summarizeFetch(result) {
  return {
    url: result.url,
    finalUrl: result.finalUrl || null,
    xRobotsTag: result.xRobotsTag || null,
    httpStatus: result.status ?? null,
    contentType: result.contentType || null,
    responseTimeMs: result.responseTimeMs ?? null,
    redirectChain: result.redirectChain || [],
    fetchError: result.error || null,
    fetchErrorCode: result.errorCode || null,
  };
}

// Breadth-first site crawl
async function crawlWebsite(startUrl, options = {}) {
  const limits = { ...CRAWL_LIMITS, ...(options.limits || {}) };
  const guard = options.guard || createUrlGuard({ allowPrivateNetwork: options.allowPrivateNetwork });
  const onProgress = options.onProgress || (() => {});
  const shouldStop = options.shouldStop || (() => false);
  const startedAt = Date.now();

  const start = normalizeUrl(startUrl);
  if (!start) throw crawlError("INVALID_WEBSITE_URL", "Website URL is invalid");
  const startObj = new URL(start);
  await guard(startObj);

  const site = siteKey(startObj.hostname);
  const isInternal = (u) => /^https?:$/.test(u.protocol) && siteKey(u.hostname) === site;

  const canFollow = (u) => isInternal(u);
  const first = await fetchPage(start, { guard, timeoutMs: limits.timeoutMs, maxBytes: limits.maxBytes, canFollow });
  let primary = startObj;
  if (first.finalUrl && first.finalUrl !== start) {
    let finalObj = null;
    try { finalObj = new URL(first.finalUrl); } catch { finalObj = null; }
    if (finalObj && siteKey(finalObj.hostname) !== site) {
      throw crawlError("OFF_SITE_REDIRECT", `Website redirects to another domain (${finalObj.hostname})`);
    }
    if (finalObj) primary = finalObj;
  }
  if (!first.status && first.errorCode) {
    throw crawlError(first.errorCode, first.error || "Website could not be reached");
  }
  const toKey = sameSiteNormalizer(site, primary);

  const robotsOrigin = new URL(first.finalUrl || start).origin;
  const robotsAllowed = options.ignoreRobots ? () => true : await loadRobots(robotsOrigin, guard);

  const seen = new Set([start]);
  const blocked = new Set();
  const queue = [];
  const pages = [];
  const statusByUrl = new Map();
  const skipped = { robots: 0, limit: 0, depth: 0, nonHtml: 0 };
  const nonHtml = new Set();
  let fetched = 0;
  let limitReached = false;
  let inFlight = 0;

  const enqueue = (rawKey, depth) => {
    const key = rawKey ? toKey(rawKey) : null;
    if (!key || seen.has(key) || blocked.has(key)) return;
    const u = new URL(key);
    if (!isInternal(u)) return;
    if (hasBinaryExtension(u.pathname)) { nonHtml.add(key); return; }
    if (!robotsAllowed(u)) { blocked.add(key); skipped.robots += 1; return; }
    if (depth > limits.maxDepth) { skipped.depth += 1; return; }
    if (seen.size >= limits.maxPages) { limitReached = true; skipped.limit += 1; return; }
    seen.add(key);
    queue.push({ url: key, depth });
  };

  const handleResult = (item, result) => {
    fetched += 1;
    statusByUrl.set(item.url, { status: result.status ?? null, error: result.status == null ? result.error || null : null });
    const record = buildRecord(item, result, { toKey, isInternal, maxLinks: limits.maxLinksPerPage });
    if (record.isRedirect && record.finalKey) {
      try {
        const finalObj = new URL(record.finalKey);
        if (isInternal(finalObj)) enqueue(record.finalKey, item.depth);
      } catch { }
    }
    if (record.skip) {
      nonHtml.add(item.url);
      return;
    }
    if (record.extracted) {
      for (const link of record.extracted.internalLinks) enqueue(link, item.depth + 1);
    }
    pages.push(record);
  };

  handleResult({ url: start, depth: 0 }, first);
  onProgress({ discovered: seen.size, crawled: fetched, queued: queue.length });

  await new Promise((resolve) => {
    let stopped = false;
    const pump = () => {
      if (stopped) return;
      const outOfTime = Date.now() - startedAt > limits.maxDurationMs;
      if (outOfTime || shouldStop()) {
        if (outOfTime) limitReached = true;
        queue.length = 0;
      }
      if (!queue.length && inFlight === 0) {
        stopped = true;
        resolve();
        return;
      }
      while (inFlight < limits.concurrency && queue.length) {
        const item = queue.shift();
        inFlight += 1;
        fetchPage(item.url, { guard, timeoutMs: limits.timeoutMs, maxBytes: limits.maxBytes, canFollow })
          .then((result) => {
            try {
              handleResult(item, result);
            } catch (err) {
              pages.push({ ...summarizeFetch(result), url: item.url, depth: item.depth, finalStatus: result.status ?? null, isRedirect: false, isHtml: true, extracted: null, kind: "error", errorReason: `Could not parse page: ${err.message}` });
            }
          })
          .catch((err) => {
            fetched += 1;
            pages.push({ url: item.url, finalUrl: null, httpStatus: null, finalStatus: null, contentType: null, responseTimeMs: null, redirectChain: [], depth: item.depth, isRedirect: false, isHtml: true, extracted: null, kind: "error", fetchError: err.message, errorReason: err.message });
          })
          .finally(() => {
            inFlight -= 1;
            onProgress({ discovered: seen.size, crawled: fetched, queued: queue.length });
            pump();
          });
      }
    };
    pump();
  });

  skipped.nonHtml = nonHtml.size;
  return {
    startUrl: start,
    primaryUrl: primary.toString(),
    blockedUrls: [...blocked],
    fetched,
    pages,
    statusByUrl,
    limitReached,
    skipped,
    durationMs: Date.now() - startedAt,
  };
}

// For single page re-crawl
async function crawlSinglePage(pageUrl, siteUrl, options = {}) {
  const guard = options.guard || createUrlGuard({ allowPrivateNetwork: options.allowPrivateNetwork });
  const siteObj = new URL(normalizeUrl(siteUrl) || siteUrl);
  const site = siteKey(siteObj.hostname);
  const isInternal = (u) => /^https?:$/.test(u.protocol) && siteKey(u.hostname) === site;
  const key = normalizeUrl(pageUrl);
  if (!key || !isInternal(new URL(key))) throw crawlError("INVALID_PAGE_URL", "Page URL is not part of this website");
  const toKey = sameSiteNormalizer(site, new URL(key));
  const result = await fetchPage(key, {
    guard,
    timeoutMs: options.timeoutMs || 10000,
    maxBytes: CRAWL_LIMITS.maxBytes,
    canFollow: (u) => isInternal(u),
  });
  const record = buildRecord({ url: key, depth: null }, result, { toKey, isInternal, maxLinks: CRAWL_LIMITS.maxLinksPerPage });
  return record;
}

module.exports = {
  CRAWL_LIMITS,
  crawlWebsite,
  crawlSinglePage,
  fetchPage,
  normalizeUrl,
  sameSiteNormalizer,
  isPrivateIp,
  createUrlGuard,
  parseRobots,
  hasBinaryExtension,
  siteKey,
};