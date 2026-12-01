// Turns a stored comment body into safe e-mail content (DEF-018).
//
// Comments are stored either as legacy plain text or as the small HTML subset
// produced by the rich-text editor (<p>, <strong>, <em>, lists, links …).
// The body is UNTRUSTED here: the browser sanitizes it, but anyone can call
// the API directly. So this renderer never copies markup through — it
// re-emits only allow-listed tags, without any attributes:
//   - text is always HTML-escaped
//   - allowed: p br strong/b em/i u s/strike/del ul ol li blockquote h1-h6
//   - <a> keeps only an http(s)/mailto/tel href (re-escaped)
//   - script/style/iframe/object/embed/svg/form controls are dropped WITH their content
//   - every other tag is dropped, its text kept
//   - unclosed tags are closed, stray closing tags ignored
const ALLOWED = new Set(["p", "br", "strong", "em", "u", "s", "ul", "ol", "li", "blockquote", "h1", "h2", "h3", "h4", "h5", "h6"]);
const ALIASES = { b: "strong", i: "em", strike: "s", del: "s", div: "p", section: "p", article: "p" };
const DROP_WITH_CONTENT = new Set(["script", "style", "iframe", "object", "embed", "noscript", "template", "svg", "math", "textarea", "select", "head", "title"]);
const VOID = new Set(["br"]);
const TAG_RE = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g;

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (s = "") => String(s).replace(/[&<>"']/g, (c) => ESCAPES[c]);

function decodeEntities(s = "") {
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => safeCodePoint(parseInt(d, 10)))
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&");
}
function safeCodePoint(n) {
  try { return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ""; } catch { return ""; }
}

// Same detection the frontend uses: real HTML starts with a tag.
const looksLikeHtml = (s) => /^\s*<[a-z][^>]*>/i.test(s || "");

function safeHref(attrs) {
  const m = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs || "");
  if (!m) return null;
  const href = decodeEntities(m[1] ?? m[2] ?? m[3] ?? "").trim();
  return /^(https?:\/\/|mailto:|tel:)/i.test(href) ? href : null;
}

// Walks the body, yielding {type:"text"|"open"|"close", ...} for allowed content only.
function* tokens(html) {
  let last = 0;
  let dropping = null; // name of a DROP_WITH_CONTENT element we're skipping
  TAG_RE.lastIndex = 0;
  for (let m; (m = TAG_RE.exec(html)); ) {
    if (!dropping && m.index > last) yield { type: "text", value: decodeEntities(html.slice(last, m.index)) };
    last = TAG_RE.lastIndex;
    if (m[0].startsWith("<!--")) continue;
    const closing = m[1] === "/";
    const raw = m[2].toLowerCase();
    if (dropping) {
      if (closing && raw === dropping) dropping = null;
      continue;
    }
    if (DROP_WITH_CONTENT.has(raw)) {
      if (!closing && !/\/\s*$/.test(m[3])) dropping = raw;
      continue;
    }
    if (raw === "a") {
      if (closing) yield { type: "close", tag: "a" };
      else { const href = safeHref(m[3]); if (href) yield { type: "open", tag: "a", href }; }
      continue;
    }
    const tag = ALIASES[raw] || raw;
    if (!ALLOWED.has(tag)) continue; // unknown tag: drop the tag, keep its text
    yield { type: closing ? "close" : "open", tag };
  }
  if (!dropping && last < html.length) yield { type: "text", value: decodeEntities(html.slice(last)) };
}

const P_STYLE = ' style="margin:0 0 8px;"';
const A_STYLE = ' style="color:#0a66c2;text-decoration:underline;"';

// Stored body → safe HTML for the e-mail "Comment" block.
function commentToEmailHtml(body) {
  if (!body) return "";
  if (!looksLikeHtml(body)) return escapeHtml(body).replace(/\r?\n/g, "<br/>"); // legacy plain text (unchanged behaviour)
  const out = [];
  const stack = [];
  for (const t of tokens(String(body))) {
    if (t.type === "text") { out.push(escapeHtml(t.value)); continue; }
    if (t.type === "open") {
      if (VOID.has(t.tag)) { out.push("<br/>"); continue; }
      if (t.tag === "a") out.push(`<a href="${escapeHtml(t.href)}"${A_STYLE}>`);
      else out.push(`<${t.tag}${t.tag === "p" ? P_STYLE : ""}>`);
      stack.push(t.tag);
      continue;
    }
    // close: only if that tag is open; closes anything opened inside it
    if (VOID.has(t.tag)) continue;
    const at = stack.lastIndexOf(t.tag);
    if (at === -1) continue;
    while (stack.length > at) out.push(`</${stack.pop()}>`);
  }
  while (stack.length) out.push(`</${stack.pop()}>`);
  return out.join("").trim();
}

// Stored body → readable plain text (text/plain alternative, previews).
function commentToPlainText(body) {
  if (!body) return "";
  if (!looksLikeHtml(body)) return String(body);
  const parts = [];
  for (const t of tokens(String(body))) {
    if (t.type === "text") parts.push(t.value.replace(/[ \t\r\n\f]+/g, " "));
    else if (t.type === "open" && t.tag === "br") parts.push("\n");
    else if (t.type === "open" && t.tag === "li") parts.push("\n• ");
    else if (t.type === "close" && /^(p|h[1-6]|blockquote|ul|ol)$/.test(t.tag)) parts.push("\n\n");
    else if (t.type === "open" && t.tag === "a") parts.push(""); // link text follows
  }
  return parts.join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

module.exports = { commentToEmailHtml, commentToPlainText, looksLikeHtml };
