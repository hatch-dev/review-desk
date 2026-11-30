const { fetchPage } = require("./seoContentCrawler");

const ROBOTS_MAX_BYTES = 512 * 1024;
const ROBOTS_TIMEOUT_MS = 10000;
const MAX_STORED_CONTENT = 20000;
const MAX_AFFECTED_URLS = 200;
const AUDIT_AGENTS = ["googlebot", "bingbot", "*"];

const KNOWN_FIELDS = new Set(["user-agent", "allow", "disallow", "sitemap", "crawl-delay", "host", "noindex", "clean-param", "request-rate", "visit-time"]);

function compilePath(path) {
  const escaped = String(path || "")
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*");
  const anchored = escaped.endsWith("\\$") ? `${escaped.slice(0, -2)}$` : escaped;
  return new RegExp(`^${anchored}`);
}

// Structured robots.txt parse
function parseRobotsTxt(text) {
  const groups = [];
  const sitemaps = [];
  const unknownFields = [];
  let current = null;
  let lastWasAgent = false;
  let lineCount = 0;
  let ruleCount = 0;

  for (const rawLine of String(text || "").split(/\r?\n/)) {
    lineCount += 1;
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) {
      unknownFields.push({ line: lineCount, text: line.slice(0, 200) });
      continue;
    }
    const field = m[1].toLowerCase();
    const value = m[2].trim();
    if (field === "user-agent") {
      if (!lastWasAgent || !current) {
        current = { agents: [], rules: [], crawlDelay: null };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (field === "sitemap") {
      if (value) sitemaps.push(value);
      continue;
    }
    if (field === "allow" || field === "disallow") {
      if (!current) {
        current = { agents: ["*"], rules: [], crawlDelay: null, implicitAgent: true };
        groups.push(current);
      }
      current.rules.push({ type: field, path: value, emptyValue: value === "" });
      if (value !== "") ruleCount += 1;
      continue;
    }
    if (field === "crawl-delay" && current) {
      const delay = Number(value);
      current.crawlDelay = Number.isFinite(delay) ? delay : null;
      continue;
    }
    if (!KNOWN_FIELDS.has(field)) unknownFields.push({ line: lineCount, text: line.slice(0, 200) });
  }

  return { groups, sitemaps, unknownFields, lineCount, ruleCount };
}

// Groups that apply to one agent
function groupsForAgent(groups, agentName) {
  const name = String(agentName || "").toLowerCase();
  if (name === "*") return groups.filter((g) => g.agents.includes("*"));
  let best = null;
  for (const g of groups) {
    for (const a of g.agents) {
      if (a === "*") continue;
      if (name.includes(a) && (!best || a.length > best.length)) best = a;
    }
  }
  if (best) return groups.filter((g) => g.agents.includes(best));
  return groups.filter((g) => g.agents.includes("*"));
}

// Longest-match rule evaluation
function evaluatePath(groups, agentName, target) {
  const applicable = groupsForAgent(groups, agentName);
  let best = null;
  for (const g of applicable) {
    for (const rule of g.rules) {
      if (rule.emptyValue) continue;
      if (!compilePath(rule.path).test(target)) continue;
      const length = rule.path.length;
      const isAllow = rule.type === "allow";
      if (!best || length > best.length || (length === best.length && isAllow && !best.allow)) {
        best = { allow: isAllow, length, path: rule.path, type: rule.type };
      }
    }
  }
  if (!best) return { allowed: true, rule: null, hasGroup: applicable.length > 0 };
  return { allowed: best.allow, rule: best, hasGroup: true };
}

function pathAndQuery(url) {
  try {
    const u = new URL(url);
    return `${u.pathname}${u.search}`;
  } catch {
    return null;
  }
}

function isAllowedForAgent(groups, agentName, url) {
  const target = pathAndQuery(url);
  if (target == null) return { allowed: true, rule: null, hasGroup: false };
  return evaluatePath(groups, agentName, target);
}

function issue(code, severity, title, description, recommendation, data = null) {
  return { code, severity, title, description, recommendation, data };
}

// Fetch and analyse robots.txt
async function auditRobots({ origin, guard, urls = [], importantUrls = [] }) {
  const robotsUrl = `${origin.replace(/\/$/, "")}/robots.txt`;
  let res;
  try {
    res = await fetchPage(robotsUrl, {
      guard,
      timeoutMs: ROBOTS_TIMEOUT_MS,
      maxBytes: ROBOTS_MAX_BYTES,
      accept: "text/plain,*/*;q=0.5",
      readBody: true,
    });
  } catch (err) {
    res = { status: null, error: err.message, redirectChain: [] };
  }

  const base = {
    robotsUrl,
    httpStatus: res.status ?? null,
    finalUrl: res.finalUrl || null,
    redirectChain: res.redirectChain || [],
    content: null,
    groups: [],
    sitemaps: [],
    unknownFields: [],
    ruleCount: 0,
    lineCount: 0,
    crawlDelay: null,
    agentSummaries: [],
    googleBlockedSiteWide: false,
    blockedUrls: [],
    blockedCount: 0,
    checkedUrlCount: 0,
    issues: [],
  };

  if (res.status == null) {
    return {
      ...base,
      state: "error",
      error: res.error || "robots.txt could not be fetched",
      issues: [issue(
        "ROBOTS_UNREACHABLE",
        "warning",
        "robots.txt could not be fetched",
        `${robotsUrl} did not respond (${res.error || "no response"}).`,
        "Make sure robots.txt is reachable; search engines may crawl conservatively if it keeps failing."
      )],
    };
  }

  if (res.status === 404 || res.status === 410) {
    return {
      ...base,
      state: "missing",
      error: null,
      issues: [issue(
        "ROBOTS_MISSING",
        "notice",
        "No robots.txt found",
        `${robotsUrl} returns HTTP ${res.status}. Crawling is therefore unrestricted by robots.txt.`,
        "Add a robots.txt with a Sitemap declaration if you want to guide crawlers."
      )],
    };
  }

  if (res.status >= 400) {
    return {
      ...base,
      state: "error",
      error: `HTTP ${res.status}`,
      issues: [issue(
        "ROBOTS_ERROR_STATUS",
        res.status >= 500 ? "critical" : "warning",
        "robots.txt returns an error status",
        `${robotsUrl} returns HTTP ${res.status}.`,
        res.status >= 500
          ? "Fix the server error; a persistent 5xx on robots.txt can stop crawling of the whole site."
          : "Serve robots.txt with HTTP 200 or remove it so it returns 404."
      )],
    };
  }

  const text = res.html || "";
  const parsed = parseRobotsTxt(text);
  const issues = [];

  const contentType = (res.contentType || "").toLowerCase();
  if (contentType && !contentType.includes("text/plain")) {
    issues.push(issue(
      "ROBOTS_CONTENT_TYPE",
      "notice",
      "robots.txt is not served as text/plain",
      `The file is served as "${res.contentType}".`,
      "Serve robots.txt with Content-Type: text/plain."
    ));
  }
  if (!text.trim()) {
    issues.push(issue(
      "ROBOTS_EMPTY",
      "notice",
      "robots.txt is empty",
      "The file exists but contains no rules.",
      "Add rules or a Sitemap declaration, or remove the empty file."
    ));
  }
  if (parsed.unknownFields.length) {
    issues.push(issue(
      "ROBOTS_SYNTAX",
      "notice",
      "Unrecognised robots.txt lines",
      `${parsed.unknownFields.length} line(s) could not be parsed as a robots.txt directive, for example line ${parsed.unknownFields[0].line}: "${parsed.unknownFields[0].text}".`,
      "Remove or correct lines that are not valid robots.txt directives.",
      { lines: parsed.unknownFields.slice(0, 20) }
    ));
  }
  if (!parsed.sitemaps.length) {
    issues.push(issue(
      "ROBOTS_NO_SITEMAP",
      "notice",
      "No Sitemap declared in robots.txt",
      "robots.txt does not contain a Sitemap: line.",
      "Add a Sitemap: line pointing at your sitemap index or sitemap.xml."
    ));
  }

  const agentSummaries = AUDIT_AGENTS.map((agent) => {
    const applicable = groupsForAgent(parsed.groups, agent);
    const root = evaluatePath(parsed.groups, agent, "/");
    return {
      agent,
      hasOwnGroup: applicable.some((g) => g.agents.some((a) => a !== "*")),
      ruleCount: applicable.reduce((sum, g) => sum + g.rules.filter((r) => !r.emptyValue).length, 0),
      disallowCount: applicable.reduce((sum, g) => sum + g.rules.filter((r) => r.type === "disallow" && !r.emptyValue).length, 0),
      allowCount: applicable.reduce((sum, g) => sum + g.rules.filter((r) => r.type === "allow" && !r.emptyValue).length, 0),
      crawlDelay: applicable.find((g) => g.crawlDelay != null)?.crawlDelay ?? null,
      rootAllowed: root.allowed,
      rootRule: root.rule ? `${root.rule.type === "allow" ? "Allow" : "Disallow"}: ${root.rule.path}` : null,
    };
  });

  const googleSummary = agentSummaries.find((s) => s.agent === "googlebot");
  const googleBlockedSiteWide = Boolean(googleSummary && !googleSummary.rootAllowed);
  if (googleBlockedSiteWide) {
    issues.push(issue(
      "ROBOTS_BLOCKS_GOOGLE",
      "critical",
      "robots.txt blocks Googlebot from the whole site",
      `The rule "${googleSummary.rootRule}" applies to Googlebot at the site root, so no URL can be crawled.`,
      "Remove or narrow that Disallow rule if the site should be crawled."
    ));
  }

  const candidates = [...new Set([...importantUrls, ...urls])];
  const blockedUrls = [];
  let checked = 0;
  for (const url of candidates) {
    checked += 1;
    const google = isAllowedForAgent(parsed.groups, "googlebot", url);
    const wildcard = isAllowedForAgent(parsed.groups, "*", url);
    if (google.allowed && wildcard.allowed) continue;
    if (blockedUrls.length < MAX_AFFECTED_URLS) {
      const rule = (!google.allowed ? google.rule : wildcard.rule);
      blockedUrls.push({
        url,
        agent: !google.allowed ? "Googlebot" : "*",
        rule: rule ? `${rule.type === "allow" ? "Allow" : "Disallow"}: ${rule.path}` : null,
        important: importantUrls.includes(url),
      });
    }
  }
  const blockedCount = candidates.filter((url) => !isAllowedForAgent(parsed.groups, "googlebot", url).allowed
    || !isAllowedForAgent(parsed.groups, "*", url).allowed).length;

  if (blockedCount && !googleBlockedSiteWide) {
    issues.push(issue(
      "ROBOTS_BLOCKS_CRAWLED_URLS",
      "warning",
      "robots.txt blocks discovered URLs",
      `${blockedCount} of ${candidates.length} discovered URL(s) match a Disallow rule, for example ${blockedUrls.slice(0, 3).map((b) => b.url).join(", ")}.`,
      "Check that these URLs are meant to be blocked; blocked pages cannot be crawled or updated in search results.",
      { blocked: blockedCount, checked: candidates.length }
    ));
  }

  return {
    ...base,
    state: "found",
    error: null,
    content: text.slice(0, MAX_STORED_CONTENT),
    contentTruncated: text.length > MAX_STORED_CONTENT,
    groups: parsed.groups.map((g) => ({
      agents: g.agents,
      crawlDelay: g.crawlDelay,
      rules: g.rules.map((r) => ({ type: r.type, path: r.path, emptyValue: r.emptyValue })),
    })),
    sitemaps: [...new Set(parsed.sitemaps)],
    unknownFields: parsed.unknownFields.slice(0, 50),
    ruleCount: parsed.ruleCount,
    lineCount: parsed.lineCount,
    agentSummaries,
    googleBlockedSiteWide,
    blockedUrls,
    blockedCount,
    checkedUrlCount: checked,
    issues,
  };
}

module.exports = {
  AUDIT_AGENTS,
  auditRobots,
  compilePath,
  evaluatePath,
  groupsForAgent,
  isAllowedForAgent,
  parseRobotsTxt,
};