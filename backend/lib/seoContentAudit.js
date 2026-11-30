const { normalizeUrl } = require("./seoContentCrawler");

// Score deductions per issue
const AUDIT_RULES = {
  TITLE_MISSING: { severity: "critical", deduction: 20, title: "Missing title" },
  TITLE_SHORT: { severity: "warning", deduction: 5, title: "Title too short" },
  TITLE_LONG: { severity: "warning", deduction: 5, title: "Title too long" },
  META_MISSING: { severity: "critical", deduction: 15, title: "Missing meta description" },
  META_SHORT: { severity: "warning", deduction: 5, title: "Meta description too short" },
  META_LONG: { severity: "warning", deduction: 5, title: "Meta description too long" },
  H1_MISSING: { severity: "critical", deduction: 15, title: "Missing H1" },
  H1_MULTIPLE: { severity: "warning", deduction: 5, title: "Multiple H1 headings" },
  THIN_CONTENT: { severity: "warning", deduction: 15, title: "Thin content" },
  CANONICAL_MISSING: { severity: "notice", deduction: 5, title: "Missing canonical URL" },
  BROKEN_INTERNAL_LINKS: { severity: "critical", deduction: 10, title: "Broken internal links" },
  IMAGES_MISSING_ALT: { severity: "warning", deduction: 5, title: "Images missing alt text" },
  DUPLICATE_TITLE: { severity: "warning", deduction: 10, title: "Duplicate title" },
  DUPLICATE_META: { severity: "warning", deduction: 5, title: "Duplicate meta description" },
  DUPLICATE_CONTENT: { severity: "warning", deduction: 15, title: "Duplicate content" },
  NEAR_DUPLICATE_CONTENT: { severity: "notice", deduction: 10, title: "Near-duplicate content" },
  CONTENT_TRUNCATED: { severity: "notice", deduction: 0, title: "Page too large to read fully" },
};

const THRESHOLDS = {
  titleMin: 30,
  titleMax: 60,
  metaMin: 70,
  metaMax: 160,
  thinWords: 300,
  duplicateMinWords: 50,
  nearDuplicateMinWords: 100,
  nearDuplicateMaxBits: 3,
};

const SCORE_METHOD = {
  base: 100,
  min: 0,
  scoredPages: "Content pages only (HTTP 200 HTML, not redirected)",
  deductions: Object.fromEntries(
    Object.entries(AUDIT_RULES).filter(([, r]) => r.deduction > 0).map(([code, r]) => [code, r.deduction])
  ),
  thresholds: THRESHOLDS,
  note: "Internal content health score from on-page checks. Not a Google ranking score.",
};

function isAuditable(page) {
  return page.kind === "content";
}

function canonicalPointsElsewhere(page) {
  if (!page.canonicalUrl) return false;
  const canonical = normalizeUrl(page.canonicalUrl);
  if (!canonical) return false;
  const own = normalizeUrl(page.finalUrl || page.url);
  return canonical !== own && canonical !== page.url;
}

function hammingHex(a, b) {
  let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let count = 0;
  while (x) {
    count += Number(x & 1n);
    x >>= 1n;
  }
  return count;
}

function groupBy(pages, keyFn) {
  const map = new Map();
  for (const p of pages) {
    const key = keyFn(p);
    if (!key) continue;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(p.url);
  }
  const result = new Map();
  for (const urls of map.values()) {
    if (urls.length < 2) continue;
    for (const u of urls) result.set(u, urls.filter((x) => x !== u));
  }
  return result;
}

// Cross-page duplicate detection
function computeDuplicates(pages) {
  const eligible = pages.filter((p) => isAuditable(p) && !canonicalPointsElsewhere(p));
  const titles = groupBy(eligible, (p) => (p.title ? p.title.trim().toLowerCase() : null));
  const metas = groupBy(eligible, (p) => (p.metaDescription ? p.metaDescription.trim().toLowerCase() : null));
  const content = groupBy(eligible, (p) => (p.contentHash && p.wordCount >= THRESHOLDS.duplicateMinWords ? p.contentHash : null));

  const near = new Map();
  const candidates = eligible.filter((p) => p.simhash && p.wordCount >= THRESHOLDS.nearDuplicateMinWords);
  for (let i = 0; i < candidates.length; i += 1) {
    for (let j = i + 1; j < candidates.length; j += 1) {
      const a = candidates[i];
      const b = candidates[j];
      if (a.contentHash && a.contentHash === b.contentHash) continue;
      if (hammingHex(a.simhash, b.simhash) > THRESHOLDS.nearDuplicateMaxBits) continue;
      if (!near.has(a.url)) near.set(a.url, []);
      if (!near.has(b.url)) near.set(b.url, []);
      near.get(a.url).push(b.url);
      near.get(b.url).push(a.url);
    }
  }
  return { titles, metas, content, near };
}

function issue(code, detail, recommendation, data = null) {
  const rule = AUDIT_RULES[code];
  return { code, severity: rule.severity, title: rule.title, detail, recommendation, deduction: rule.deduction, data };
}

function listPreview(urls, max = 5) {
  const shown = urls.slice(0, max).join(", ");
  return urls.length > max ? `${shown} and ${urls.length - max} more` : shown;
}

function findBrokenLinks(page, statusByUrl) {
  const broken = [];
  for (const link of page.internalLinks || []) {
    const known = statusByUrl.get(link);
    if (!known) continue;
    if ((known.status != null && known.status >= 400) || (known.status == null && known.error)) {
      broken.push({ url: link, status: known.status ?? null, error: known.status == null ? known.error : null });
    }
  }
  return broken;
}

// Audit one stored page
function auditPage(page, { statusByUrl = new Map(), duplicates = null } = {}) {
  const issues = [];
  if (!isAuditable(page)) return { issues, score: null, brokenInternalLinks: [] };

  if (page.truncated) {
    issues.push(issue("CONTENT_TRUNCATED", "Only the first part of the HTML was read.", "Reduce the page's HTML size."));
  }

  const title = (page.title || "").trim();
  if (!title) {
    issues.push(issue("TITLE_MISSING", "No <title> text was found.", "Add a unique, descriptive title tag."));
  } else if (title.length < THRESHOLDS.titleMin) {
    issues.push(issue("TITLE_SHORT", `Title is ${title.length} characters (recommended ${THRESHOLDS.titleMin}–${THRESHOLDS.titleMax}).`, "Expand the title to describe the page more fully."));
  } else if (title.length > THRESHOLDS.titleMax) {
    issues.push(issue("TITLE_LONG", `Title is ${title.length} characters (recommended ${THRESHOLDS.titleMin}–${THRESHOLDS.titleMax}).`, "Shorten the title so it is not cut off in search results."));
  }

  const meta = (page.metaDescription || "").trim();
  if (!meta) {
    issues.push(issue("META_MISSING", "No meta description was found.", "Add a meta description summarising the page."));
  } else if (meta.length < THRESHOLDS.metaMin) {
    issues.push(issue("META_SHORT", `Meta description is ${meta.length} characters (recommended ${THRESHOLDS.metaMin}–${THRESHOLDS.metaMax}).`, "Expand the meta description."));
  } else if (meta.length > THRESHOLDS.metaMax) {
    issues.push(issue("META_LONG", `Meta description is ${meta.length} characters (recommended ${THRESHOLDS.metaMin}–${THRESHOLDS.metaMax}).`, "Shorten the meta description."));
  }

  const h1s = (page.h1 || []).filter((h) => h.trim());
  if (!h1s.length) {
    issues.push(issue("H1_MISSING", "No H1 heading with text was found.", "Add one H1 heading describing the page topic."));
  } else if (h1s.length > 1) {
    issues.push(issue("H1_MULTIPLE", `${h1s.length} H1 headings were found.`, "Keep one H1 and use H2/H3 for sub-sections."));
  }

  if ((page.wordCount ?? 0) < THRESHOLDS.thinWords) {
    issues.push(issue("THIN_CONTENT", `Main content has ${page.wordCount ?? 0} words (threshold ${THRESHOLDS.thinWords}).`, "Add more useful content to this page."));
  }

  if (!page.canonicalUrl) {
    issues.push(issue("CANONICAL_MISSING", "No rel=\"canonical\" link was found.", "Add a canonical link tag pointing to the preferred URL."));
  }

  const brokenInternalLinks = findBrokenLinks(page, statusByUrl);
  if (brokenInternalLinks.length) {
    issues.push(issue(
      "BROKEN_INTERNAL_LINKS",
      `${brokenInternalLinks.length} internal link(s) returned an error: ${listPreview(brokenInternalLinks.map((b) => b.url))}.`,
      "Fix or remove the broken internal links.",
      { count: brokenInternalLinks.length }
    ));
  }

  if (page.imagesMissingAlt > 0) {
    issues.push(issue(
      "IMAGES_MISSING_ALT",
      `${page.imagesMissingAlt} of ${page.imageCount} image(s) have no alt attribute.`,
      "Add alt text to meaningful images (use alt=\"\" for decorative ones).",
      { count: page.imagesMissingAlt }
    ));
  }

  if (duplicates) {
    const dt = duplicates.titles.get(page.url);
    if (dt) issues.push(issue("DUPLICATE_TITLE", `Same title as: ${listPreview(dt)}.`, "Give each page a unique title.", { urls: dt.slice(0, 20) }));
    const dm = duplicates.metas.get(page.url);
    if (dm) issues.push(issue("DUPLICATE_META", `Same meta description as: ${listPreview(dm)}.`, "Give each page a unique meta description.", { urls: dm.slice(0, 20) }));
    const dc = duplicates.content.get(page.url);
    if (dc) issues.push(issue("DUPLICATE_CONTENT", `Same main content as: ${listPreview(dc)}.`, "Make the content unique or set a canonical URL.", { urls: dc.slice(0, 20) }));
    const nd = duplicates.near.get(page.url);
    if (nd) issues.push(issue("NEAR_DUPLICATE_CONTENT", `Very similar main content to: ${listPreview(nd)}.`, "Differentiate the content or consolidate the pages.", { urls: nd.slice(0, 20) }));
  }

  const totalDeduction = issues.reduce((sum, i) => sum + i.deduction, 0);
  const score = Math.max(SCORE_METHOD.min, SCORE_METHOD.base - totalDeduction);
  return { issues, score, brokenInternalLinks };
}

module.exports = {
  AUDIT_RULES,
  THRESHOLDS,
  SCORE_METHOD,
  auditPage,
  computeDuplicates,
  isAuditable,
};