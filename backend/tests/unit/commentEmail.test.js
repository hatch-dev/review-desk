// DEF-018: rich-text comments in notification e-mails.
for (const k of ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "GMAIL_USER", "GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN"]) process.env[k] = "";

const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { commentToEmailHtml, commentToPlainText } = require("../../lib/commentFormat");

describe("formatted comments render as formatting, not literal tags", () => {
  test("bold / italic / underline", () => {
    const html = commentToEmailHtml("<p>Make the <strong>logo</strong> <em>bigger</em> and <u>blue</u></p>");
    assert.match(html, /<strong>logo<\/strong>/);
    assert.match(html, /<em>bigger<\/em>/);
    assert.match(html, /<u>blue<\/u>/);
    assert.ok(!html.includes("&lt;"), "no escaped (literal) tags");
  });

  test("<b>/<i> from older editors are normalised to <strong>/<em>", () => {
    assert.match(commentToEmailHtml("<p><b>B</b> <i>I</i></p>"), /<strong>B<\/strong> <em>I<\/em>/);
  });

  test("lists, quotes and safe links survive", () => {
    const html = commentToEmailHtml('<ul><li>one</li><li>two</li></ul><blockquote>quoted</blockquote><p><a href="https://example.com/a?x=1&amp;y=2" target="_blank" rel="noopener">site</a></p>');
    assert.match(html, /<ul><li>one<\/li><li>two<\/li><\/ul>/);
    assert.match(html, /<blockquote>quoted<\/blockquote>/);
    assert.match(html, /<a href="https:\/\/example\.com\/a\?x=1&amp;y=2" style="[^"]*">site<\/a>/);
    assert.ok(!/target=|rel=/.test(html), "only href is kept on links");
  });

  test("unclosed tags are closed and stray closing tags ignored", () => {
    assert.equal(commentToEmailHtml("<p><strong>bold to the end"), '<p style="margin:0 0 8px;"><strong>bold to the end</strong></p>');
    assert.ok(!commentToEmailHtml("<p>text</em></p>").includes("</em>"));
  });

  test("entities are displayed correctly (no double escaping)", () => {
    const html = commentToEmailHtml("<p>Tom &amp; Jerry &lt;3 &quot;quotes&quot;</p>");
    assert.match(html, /Tom &amp; Jerry &lt;3 &quot;quotes&quot;/);
    assert.ok(!html.includes("&amp;amp;"));
  });
});

describe("legacy plain-text comments are unchanged", () => {
  test("escaped, newlines become <br/>", () => {
    assert.equal(commentToEmailHtml("Line 1\nLine <2> & more"), "Line 1<br/>Line &lt;2&gt; &amp; more");
  });
  test("plain text passes through the text/plain version untouched", () => {
    assert.equal(commentToPlainText("Looks good!\nShip it."), "Looks good!\nShip it.");
  });
});

describe("malicious / unsafe HTML never renders", () => {
  const cases = {
    "script tag + content": '<p>hi</p><script>alert(document.cookie)</script>',
    "event handler attributes": '<p onclick="alert(1)" style="background:url(javascript:alert(1))">hi</p>',
    "image with onerror": '<p>hi<img src=x onerror="alert(1)"></p>',
    "iframe / svg / style": '<p>hi</p><iframe src="https://evil.example"></iframe><svg onload="alert(1)"><circle/></svg><style>*{display:none}</style>',
    "javascript: link": '<p><a href="javascript:alert(1)">click</a></p>',
    "data: link": '<p><a href="data:text/html;base64,PHNjcmlwdD4=">click</a></p>',
    "attribute injection via href": '<p><a href="https://ok.example/&quot; onmouseover=&quot;alert(1)">x</a></p>',
    "tag smuggling": '<p><scr<script>ipt>alert(1)</script></p>',
    "html comment hiding markup": "<p>hi<!-- <script>alert(1)</script> --></p>",
    "form controls": '<p>hi</p><form action="https://evil"><input name=p><textarea>x</textarea></form>',
  };
  for (const [name, input] of Object.entries(cases)) {
    test(name, () => {
      const html = commentToEmailHtml(input);
      assert.ok(!/<(script|iframe|svg|style|img|form|input|textarea)\b/i.test(html), `no dangerous element in: ${html}`);
      // look at real attribute positions only (quoted values may legitimately contain escaped text)
      assert.ok(!/\son[a-z]+\s*=/i.test(html.replace(/"[^"]*"/g, '""')), `no event-handler attribute in: ${html}`);
      assert.ok(!/href="\s*(javascript|data):/i.test(html), `no javascript:/data: href in: ${html}`);
      assert.ok(!/alert\(document\.cookie\)/.test(html), "script content is dropped, not shown");
    });
  }
  test("link text is kept when an unsafe href is removed", () => {
    assert.match(commentToEmailHtml('<p><a href="javascript:alert(1)">click</a></p>'), />click</);
  });
  test("href attribute injection stays inside the (escaped) href value", () => {
    const html = commentToEmailHtml('<p><a href="https://ok.example/&quot; onmouseover=&quot;alert(1)">x</a></p>');
    const tag = html.match(/<a [^>]*>/)[0];
    assert.equal((tag.match(/"/g) || []).length, 4, `exactly href="…" and style="…": ${tag}`);
  });
});

describe("plain-text alternative is readable", () => {
  test("formatting removed, bullets and line breaks kept, entities decoded", () => {
    const text = commentToPlainText("<p>Please fix:</p><ul><li><strong>logo</strong> size</li><li>colour &amp; font</li></ul><p>Thanks<br>Andy</p>");
    assert.equal(text, "Please fix:\n\n• logo size\n• colour & font\n\nThanks\nAndy");
    assert.ok(!/[<>]/.test(text));
  });
  test("script content never leaks into the text version", () => {
    assert.equal(commentToPlainText("<p>hi</p><script>alert(1)</script>"), "hi");
  });
});

describe("full notification e-mail (buildEmailHtml)", () => {
  const { buildEmailHtml } = require("../../lib/notify");
  test("rich comment shows formatted inside the Comment block — no literal tags", () => {
    const html = buildEmailHtml({ message: 'Andy commented on "Launch post"', url: "https://example.com/p/1", commentBody: "<p>Make the <strong>logo</strong> bigger</p>" });
    assert.match(html, />Comment</);
    assert.match(html, /Make the <strong>logo<\/strong> bigger/);
    assert.ok(!html.includes("&lt;strong&gt;"), "no escaped <strong> visible to the reader");
    assert.ok(!html.includes("&lt;p&gt;"), "no escaped <p> visible to the reader");
  });
  test("a malicious comment cannot inject markup into the e-mail", () => {
    const base = buildEmailHtml({ message: "x", url: "https://example.com" }); // template only (has its own logo <img>)
    const html = buildEmailHtml({ message: "x", url: "https://example.com", commentBody: '<p>hi<img src=x onerror="alert(1)"></p><script>alert(1)</script>' });
    assert.ok(!/<script|onerror=/i.test(html), "no script / event handler");
    assert.equal((html.match(/<img\b/gi) || []).length, (base.match(/<img\b/gi) || []).length, "no extra <img> beyond the template's logo");
  });
});
