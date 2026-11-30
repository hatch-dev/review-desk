// Rich-text feedback comments: the sanitizer is the security boundary that
// decides what HTML is ever rendered with dangerouslySetInnerHTML.
import { describe, test, expect } from "vitest";
import { sanitizeCommentHtml, commentToHtml, commentToPlainText, clipboardToHtml } from "../../utils/richComment";

describe("sanitizeCommentHtml — XSS protection", () => {
  test("removes <script>, <style>, <iframe>, <img>, forms and their content", () => {
    const out = sanitizeCommentHtml(
      "<p>ok</p><script>alert(1)</script><style>p{}</style><iframe src='//evil'></iframe><img src=x onerror=alert(1)><form><input value=x></form>"
    );
    expect(out).toBe("<p>ok</p>");
  });
  test("strips every attribute except safe link hrefs", () => {
    const out = sanitizeCommentHtml('<p onclick="alert(1)" style="color:red" class="x">hi</p>');
    expect(out).toBe("<p>hi</p>");
  });
  test("drops javascript:/data: links but keeps their text", () => {
    expect(sanitizeCommentHtml('<a href="javascript:alert(1)">click</a>')).toBe("<p>click</p>");
    expect(sanitizeCommentHtml('<a href="data:text/html,x">d</a>')).toBe("<p>d</p>");
  });
  test("keeps http(s)/mailto links and forces target=_blank + rel=noopener", () => {
    const out = sanitizeCommentHtml('<a href="https://example.com/x?a=1&b=2">site</a>');
    expect(out).toContain('href="https://example.com/x?a=1&amp;b=2"');
    expect(out).toContain('rel="noopener noreferrer"');
    expect(out).toContain('target="_blank"');
  });
  test("escapes text content (no tag smuggling through text)", () => {
    expect(sanitizeCommentHtml("<p>&lt;script&gt;x&lt;/script&gt;</p>")).toBe("<p>&lt;script&gt;x&lt;/script&gt;</p>");
  });
});

describe("sanitizeCommentHtml — formatting kept", () => {
  test("bold/italic/underline/lists/headings/blockquote survive, normalised", () => {
    const out = sanitizeCommentHtml("<b>B</b> <i>I</i> <u>U</u><ul><li>one</li></ul><h2>T</h2><blockquote>q</blockquote>");
    expect(out).toContain("<strong>B</strong>");
    expect(out).toContain("<em>I</em>");
    expect(out).toContain("<u>U</u>");
    expect(out).toContain("<ul><li>one</li></ul>");
    expect(out).toContain("<h2>T</h2>");
    expect(out).toContain("<blockquote>q</blockquote>");
  });
  test("Google Docs style spans become semantic tags; font-weight:normal wrappers are dropped", () => {
    expect(sanitizeCommentHtml('<span style="font-weight:700">bold</span>')).toBe("<p><strong>bold</strong></p>");
    expect(sanitizeCommentHtml('<b style="font-weight:normal"><span>plain</span></b>')).toBe("<p>plain</p>");
  });
  test("collapses empty paragraphs and runaway <br>s", () => {
    expect(sanitizeCommentHtml("<p></p><p>a</p><p><br></p>")).toBe("<p>a</p>");
    expect(sanitizeCommentHtml("a<br><br><br><br>b")).toBe("<p>a<br><br>b</p>");
  });
});

describe("legacy plain-text comments", () => {
  test("are escaped and split into paragraphs", () => {
    expect(commentToHtml("Line 1\nLine 2\n\nPara 2")).toBe("<p>Line 1<br/>Line 2</p><p>Para 2</p>");
    expect(commentToHtml("<1mm tolerance")).toBe("<p>&lt;1mm tolerance</p>");
  });
  test("empty → empty", () => {
    expect(commentToHtml("")).toBe("");
    expect(commentToHtml(null)).toBe("");
  });
});

describe("commentToPlainText (previews, emptiness checks)", () => {
  test("turns rich HTML into readable text", () => {
    expect(commentToPlainText("<p>Hello <strong>there</strong></p><ul><li>a</li><li>b</li></ul>")).toBe("Hello there\n• a\n• b");
  });
  test("whitespace-only rich content is empty", () => {
    expect(commentToPlainText("<p> </p>").trim()).toBe("");
  });
  test("plain text passes through unchanged", () => {
    expect(commentToPlainText("Marked this promotion as needing changes.")).toBe("Marked this promotion as needing changes.");
  });
});

describe("clipboardToHtml (paste / drop)", () => {
  const dt = (data) => ({ getData: (type) => data[type] || "" });
  test("prefers sanitized HTML from the clipboard", () => {
    expect(clipboardToHtml(dt({ "text/html": "<b>x</b><script>bad()</script>", "text/plain": "x" }))).toBe("<p><strong>x</strong></p>");
  });
  test("falls back to escaped plain text", () => {
    expect(clipboardToHtml(dt({ "text/plain": "a <b> c" }))).toBe("<p>a &lt;b&gt; c</p>");
  });
});
