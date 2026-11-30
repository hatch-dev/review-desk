const crypto = require("crypto");

const MAX_MAIN_CONTENT_CHARS = 100000;
const MAX_HEADINGS = 100;
const MAX_HEADING_CHARS = 500;
const MAX_RAW_LINKS = 500;

const NAMED_ENTITIES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", hellip: "…", copy: "©", reg: "®",
  trade: "™", bull: "•", middot: "·", laquo: "«", raquo: "»", euro: "€", pound: "£",
  yen: "¥", cent: "¢", deg: "°", times: "×", divide: "÷", rarr: "→", larr: "←",
  eacute: "é", egrave: "è", aacute: "á", agrave: "à", ntilde: "ñ", uuml: "ü", ouml: "ö",
  auml: "ä", ccedil: "ç", szlig: "ß", shy: "",
};

function decodeEntities(text) {
  if (!text || text.indexOf("&") === -1) return text || "";
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (match, code) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      if (!Number.isFinite(n) || n < 0 || n > 0x10ffff) return match;
      try { return String.fromCodePoint(n); } catch { return match; }
    }
    const v = NAMED_ENTITIES[code.toLowerCase()];
    return v === undefined ? match : v;
  });
}

function collapse(text) {
  return (text || "").replace(/[\s\u00a0]+/g, " ").trim();
}

function parseAttributes(tag) {
  const attrs = {};
  const inner = tag.replace(/^<\s*[a-z0-9-]+/i, "").replace(/\/?\s*>$/, "");
  const re = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(inner))) {
    const name = m[1].toLowerCase();
    if (name in attrs) continue;
    const raw = m[2] ?? m[3] ?? m[4];
    attrs[name] = raw === undefined ? null : decodeEntities(raw);
  }
  return attrs;
}

function stripBlocks(html, tags) {
  let out = html;
  for (const t of tags) {
    out = out.replace(new RegExp(`<${t}\\b[\\s\\S]*?<\\/${t}\\s*>`, "gi"), " ");
  }
  return out;
}

function htmlToText(fragment) {
  const withBreaks = fragment
    .replace(/<(br|hr)\b[^>]*>/gi, "\n")
    .replace(/<\/(p|div|section|article|li|ul|ol|h[1-6]|tr|table|blockquote|pre|header|footer|main|nav|aside|dd|dt|figure|figcaption)\s*>/gi, "\n");
  const noTags = withBreaks.replace(/<[^>]+>/g, " ");
  return decodeEntities(noTags)
    .split("\n")
    .map((line) => collapse(line))
    .filter(Boolean)
    .join("\n");
}

function countWords(text) {
  if (!text) return 0;
  const tokens = text.split(/\s+/);
  let count = 0;
  for (const t of tokens) if (/[\p{L}\p{N}]/u.test(t)) count += 1;
  return count;
}

function firstMatch(html, re) {
  const m = re.exec(html);
  return m ? m : null;
}

function largestBlock(html, tag) {
  const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}\\s*>`, "gi");
  let best = null;
  let m;
  while ((m = re.exec(html))) {
    if (!best || m[1].length > best.length) best = m[1];
  }
  return best;
}

function roleMainBlock(html) {
  const open = /<([a-z0-9]+)\b[^>]*\brole\s*=\s*["']?main["']?[^>]*>/i.exec(html);
  if (!open) return null;
  const tag = open[1].toLowerCase();
  const start = open.index + open[0].length;
  const re = new RegExp(`<(\\/?)${tag}\\b[^>]*>`, "gi");
  re.lastIndex = start;
  let depth = 1;
  let m;
  while ((m = re.exec(html))) {
    if (m[0].endsWith("/>")) continue;
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(start, m.index);
  }
  return html.slice(start);
}

function extractMainContent(cleanBody) {
  const candidates = [
    { source: "main", html: largestBlock(cleanBody, "main") },
    { source: "role-main", html: roleMainBlock(cleanBody) },
    { source: "article", html: largestBlock(cleanBody, "article") },
  ];
  for (const c of candidates) {
    if (!c.html) continue;
    const text = htmlToText(stripBlocks(c.html, ["nav", "aside", "form"]));
    if (countWords(text) >= 20) return { text, source: c.source };
  }
  const trimmed = stripBlocks(cleanBody, ["header", "nav", "footer", "aside", "form"]);
  return { text: htmlToText(trimmed), source: "body" };
}

function headings(html, level) {
  const re = new RegExp(`<h${level}\\b[^>]*>([\\s\\S]*?)<\\/h${level}\\s*>`, "gi");
  const out = [];
  let m;
  while ((m = re.exec(html)) && out.length < MAX_HEADINGS) {
    const text = collapse(decodeEntities(m[1].replace(/<[^>]+>/g, " "))).slice(0, MAX_HEADING_CHARS);
    out.push(text);
  }
  return out;
}

function resolveUrl(href, base) {
  try {
    return new URL(href, base);
  } catch {
    return null;
  }
}

// Simhash for near-duplicate check
function simhash(text) {
  const words = (text || "").toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  if (words.length < 3) return null;
  const vector = new Array(64).fill(0);
  for (let i = 0; i + 2 < words.length; i += 1) {
    const shingle = `${words[i]} ${words[i + 1]} ${words[i + 2]}`;
    const digest = crypto.createHash("md5").update(shingle).digest();
    const hi = digest.readUInt32BE(0);
    const lo = digest.readUInt32BE(4);
    for (let b = 0; b < 32; b += 1) {
      vector[b] += (hi >>> b) & 1 ? 1 : -1;
      vector[32 + b] += (lo >>> b) & 1 ? 1 : -1;
    }
  }
  let hash = "";
  for (let b = 63; b >= 0; b -= 1) hash += vector[b] > 0 ? "1" : "0";
  return BigInt(`0b${hash}`).toString(16).padStart(16, "0");
}

function contentHash(text) {
  const normalized = (text || "").toLowerCase().replace(/\s+/g, " ").trim();
  if (!normalized) return null;
  return crypto.createHash("sha256").update(normalized).digest("hex");
}

// Extract SEO data from HTML
function extractPageData(html, pageUrl, { isInternal, normalize }) {
  const source = String(html || "");
  const noComments = source.replace(/<!--[\s\S]*?-->/g, " ");
  const clean = stripBlocks(noComments, ["script", "style", "noscript", "template", "svg", "iframe", "object"]);

  const headMatch = firstMatch(clean, /<head\b[^>]*>([\s\S]*?)<\/head\s*>/i);
  const head = headMatch ? headMatch[1] : clean;
  const bodyMatch = firstMatch(clean, /<body\b[^>]*>([\s\S]*)<\/body\s*>/i) || firstMatch(clean, /<body\b[^>]*>([\s\S]*)$/i);
  const body = bodyMatch ? bodyMatch[1] : clean;

  const titleMatch = firstMatch(head, /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)
    || firstMatch(clean, /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
  const title = titleMatch ? collapse(decodeEntities(titleMatch[1])) : null;

  let metaDescription = null;
  let metaRobots = null;
  const robotsMetas = [];
  const metaRe = /<meta\b[^>]*>/gi;
  let m;
  while ((m = metaRe.exec(noComments))) {
    const a = parseAttributes(m[0]);
    const name = (a.name || "").toLowerCase();
    if (name === "description" && metaDescription === null && a.content != null) metaDescription = collapse(a.content);
    if (name === "robots" && metaRobots === null && a.content != null) metaRobots = collapse(a.content).toLowerCase();
    if ((name === "robots" || name === "googlebot") && a.content != null) {
      robotsMetas.push({ name, content: collapse(a.content).toLowerCase() });
    }
  }

  let baseHref = pageUrl;
  const baseTag = firstMatch(head, /<base\b[^>]*>/i);
  if (baseTag) {
    const a = parseAttributes(baseTag[0]);
    const resolved = a.href ? resolveUrl(a.href, pageUrl) : null;
    if (resolved && /^https?:$/.test(resolved.protocol)) baseHref = resolved.toString();
  }

  let canonicalUrl = null;
  const canonicalUrls = [];
  const canonicalRaw = [];
  const linkRe = /<link\b[^>]*>/gi;
  while ((m = linkRe.exec(noComments))) {
    const a = parseAttributes(m[0]);
    const rels = (a.rel || "").toLowerCase().split(/\s+/);
    if (rels.includes("canonical") && a.href != null) {
      const raw = String(a.href);
      const resolved = resolveUrl(raw.trim(), baseHref);
      const value = resolved ? resolved.toString() : raw.trim();
      if (canonicalUrl === null && raw.trim()) canonicalUrl = value;
      canonicalUrls.push(value);
      canonicalRaw.push(raw);
    }
  }

  const internal = new Set();
  const external = new Set();
  const rawInternal = new Set();
  const anchorRe = /<a\b[^>]*>/gi;
  while ((m = anchorRe.exec(clean))) {
    const a = parseAttributes(m[0]);
    const href = (a.href || "").trim();
    if (!href || href.startsWith("#")) continue;
    if (/^(mailto|tel|javascript|data|sms|ftp|file):/i.test(href)) continue;
    const resolved = resolveUrl(href, baseHref);
    if (!resolved || !/^https?:$/.test(resolved.protocol)) continue;
    if (isInternal(resolved)) {
      const key = normalize(resolved);
      if (key) internal.add(key);
      if (key && rawInternal.size < MAX_RAW_LINKS) rawInternal.add(resolved.toString());
    } else {
      resolved.hash = "";
      external.add(resolved.toString());
    }
  }

  let imageCount = 0;
  let imagesMissingAlt = 0;
  const imgRe = /<img\b[^>]*>/gi;
  while ((m = imgRe.exec(clean))) {
    imageCount += 1;
    const a = parseAttributes(m[0]);
    if (!("alt" in a)) imagesMissingAlt += 1;
  }

  const main = extractMainContent(body);
  const mainContent = main.text.slice(0, MAX_MAIN_CONTENT_CHARS);

  return {
    title: title === null ? null : title,
    metaDescription,
    metaRobots,
    robotsMetas,
    canonicalUrl,
    canonicalUrls,
    canonicalRaw,
    rawInternalLinks: [...rawInternal],
    h1: headings(clean, 1),
    h2: headings(clean, 2),
    h3: headings(clean, 3),
    mainContent,
    contentSource: main.source,
    wordCount: countWords(main.text),
    contentHash: contentHash(main.text),
    simhash: simhash(main.text),
    internalLinks: [...internal],
    externalLinks: [...external],
    imageCount,
    imagesMissingAlt,
  };
}

module.exports = {
  extractPageData,
  decodeEntities,
  parseAttributes,
  countWords,
  simhash,
  contentHash,
};