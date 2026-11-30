// Rich-text helpers for promotion feedback comments (matches the live site).
//
// Comments are stored as a small, sanitized HTML subset:
//   <p> <br> <hr> <h1-6> <ul>/<ol>/<li> <blockquote> <strong> <em> <u> <s> <a>
// Everything else (scripts, styles, images, iframes, attributes, inline
// styles…) is dropped. Legacy plain-text comments still render correctly:
// they are escaped and wrapped in <p> paragraphs.
import { renderRichText, looksLikeHtml } from "./helpers";

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const escapeHtml = (value) => String(value).replace(/[&<>"]/g, (ch) => ESCAPES[ch]);

// Block containers that become a plain paragraph.
const BLOCK_TAGS = new Set([
  "p", "div", "section", "article", "header", "footer", "main", "figure",
  "figcaption", "table", "thead", "tbody", "tr", "pre", "address",
]);

// Elements removed entirely, including their content.
const DROP_TAGS = new Set([
  "script", "style", "head", "meta", "link", "title", "iframe", "object",
  "embed", "noscript", "template", "svg", "canvas", "img", "button", "input",
  "select", "textarea", "form",
]);

// Inline formatting tags, normalised to one canonical tag each.
const INLINE_TAGS = {
  strong: "strong", b: "strong", em: "em", i: "em", u: "u", s: "s", strike: "s", del: "s",
};

// Only http(s), mailto and tel links survive.
function safeHref(href) {
  const value = String(href || "").trim();
  return /^(https?:\/\/|mailto:|tel:)/i.test(value) ? value : null;
}

// Bold / italic / underline expressed through inline styles (common when
// pasting from Google Docs or Word).
function styleFlags(el) {
  const style = (el.getAttribute && el.getAttribute("style")) || "";
  return {
    bold: /font-weight\s*:\s*(bold|bolder|[6-9]00)/i.test(style),
    normalWeight: /font-weight\s*:\s*(normal|[1-5]00)/i.test(style),
    italic: /font-style\s*:\s*italic/i.test(style),
    underline: /text-decoration[^;]*underline/i.test(style),
  };
}

function walk(node, out) {
  if (node.nodeType === 3) {
    const text = node.nodeValue.replace(/[ \t\r\n\f]+/g, " ").replace(/ /g, " ");
    if (text) out.push(escapeHtml(text));
    return;
  }
  if (node.nodeType !== 1) return;

  const tag = node.tagName.toLowerCase();
  if (DROP_TAGS.has(tag)) return;

  const children = () => { for (const child of node.childNodes) walk(child, out); };
  const wrap = (open, close) => { out.push(open); children(); out.push(close); };

  if (tag === "br") { out.push("<br>"); return; }
  if (tag === "hr") { out.push("<hr>"); return; }
  if (/^h[1-6]$/.test(tag)) { wrap(`<${tag}>`, `</${tag}>`); return; }
  if (tag === "ul" || tag === "ol") { wrap(`<${tag}>`, `</${tag}>`); return; }
  if (tag === "li") { wrap("<li>", "</li>"); return; }
  if (tag === "blockquote") { wrap("<blockquote>", "</blockquote>"); return; }
  if (tag === "pre") { wrap("<p>", "</p>"); return; }
  if (tag === "td" || tag === "th") { children(); out.push(" "); return; }
  if (BLOCK_TAGS.has(tag)) { wrap("<p>", "</p>"); return; }

  if (tag === "a") {
    const href = safeHref(node.getAttribute("href"));
    if (href) wrap(`<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">`, "</a>");
    else children();
    return;
  }

  if (INLINE_TAGS[tag]) {
    const canonical = INLINE_TAGS[tag];
    // Google Docs wraps whole documents in <b style="font-weight:normal">.
    if (canonical === "strong" && styleFlags(node).normalWeight) { children(); return; }
    wrap(`<${canonical}>`, `</${canonical}>`);
    return;
  }

  // Unknown inline element (span, font…): keep content, translate styles.
  const flags = styleFlags(node);
  const open = [];
  const close = [];
  if (flags.bold) { open.push("<strong>"); close.unshift("</strong>"); }
  if (flags.italic) { open.push("<em>"); close.unshift("</em>"); }
  if (flags.underline) { open.push("<u>"); close.unshift("</u>"); }
  out.push(open.join(""));
  children();
  out.push(close.join(""));
}

// Collapse the redundant nesting / empty paragraphs the walk can produce.
function tidy(html) {
  let out = html;
  out = out.replace(/<li>\s*<p>/g, "<li>").replace(/<\/p>\s*<\/li>/g, "</li>");
  out = out.replace(/<(h[1-6]|blockquote)>\s*<p>/g, "<$1>").replace(/<\/p>\s*<\/(h[1-6]|blockquote)>/g, "</$1>");
  out = out.replace(/<p>\s*<p>/g, "<p>").replace(/<\/p>\s*<\/p>/g, "</p>");
  out = out.replace(/<p>\s*(<br>\s*)*<\/p>/g, "");
  out = out.replace(/(<(?:p|li|h[1-6]|blockquote)>)\s+/g, "$1").replace(/\s+(<\/(?:p|li|h[1-6]|blockquote)>)/g, "$1");
  out = out.replace(/(<\/(?:p|ul|ol|li|h[1-6]|blockquote)>)(\s*<br>)+(\s*<(?:p|ul|ol|h[1-6]|blockquote)\b)/g, "$1$3");
  out = out.replace(/(<br>\s*){3,}/g, "<br><br>");
  return out.trim();
}

// Sanitize arbitrary HTML down to the allowed comment subset.
export function sanitizeCommentHtml(html) {
  if (!html) return "";
  if (typeof DOMParser === "undefined") return escapeHtml(String(html).replace(/<[^>]*>/g, ""));
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const out = [];
  for (const node of doc.body.childNodes) walk(node, out);
  const joined = out.join("");
  const hasBlocks = /<(p|ul|ol|h[1-6]|blockquote|hr)\b/.test(joined);
  return tidy(hasBlocks ? joined : `<p>${joined}</p>`);
}

// Plain text → paragraphs (blank line = new paragraph, single newline = <br>).
function plainTextToHtml(text) {
  const value = String(text || "").replace(/\r\n?/g, "\n").trim();
  if (!value) return "";
  return value
    .split(/\n[ \t]*\n+/)
    .map((para) => `<p>${renderRichText(para.trim())}</p>`)
    .join("");
}

// Any stored comment body (legacy plain text or HTML) → safe HTML to render.
export function commentToHtml(body) {
  if (!body) return "";
  return looksLikeHtml(body) ? sanitizeCommentHtml(body) : plainTextToHtml(body);
}

// Any stored comment body → readable plain text (used for emptiness checks).
export function commentToPlainText(body) {
  if (!body) return "";
  if (!looksLikeHtml(body)) return String(body);
  const withBreaks = sanitizeCommentHtml(body)
    .replace(/<br>/g, "\n")
    .replace(/<\/(p|li|h[1-6]|blockquote)>/g, "\n")
    .replace(/<li>/g, "• ");
  const div = document.createElement("div");
  div.innerHTML = withBreaks;
  return (div.textContent || "").replace(/\n{3,}/g, "\n\n").trim();
}

// Clipboard / drag-and-drop data → sanitized HTML ready to insert.
export function clipboardToHtml(dataTransfer) {
  const html = dataTransfer?.getData("text/html");
  if (html && html.trim()) {
    const clean = sanitizeCommentHtml(html);
    if (clean) return clean;
  }
  return plainTextToHtml(dataTransfer?.getData("text/plain") || "");
}
