import { describe, test, expect } from "vitest";
import {
  renderRichText, looksLikeHtml, slugify, withSlug, idFromParam, isEmailType, isSocialType,
} from "../../utils/helpers";

describe("renderRichText (captions/descriptions)", () => {
  test("escapes HTML so user text can never inject markup", () => {
    const out = renderRichText('<script>alert(1)</script><img src=x onerror="alert(2)">');
    expect(out).not.toContain("<script>");
    expect(out).not.toContain("<img");
    expect(out).toContain("&lt;script&gt;");
  });
  test("supports **bold** and line breaks", () => {
    expect(renderRichText("**Hello**\nworld")).toBe("<strong>Hello</strong><br/>world");
  });
  test("auto-links URLs (and www.) without swallowing trailing punctuation", () => {
    const out = renderRichText("See www.example.com, then https://a.b/c.");
    expect(out).toContain('href="https://www.example.com"');
    expect(out).toContain('href="https://a.b/c"');
    expect(out).toMatch(/<\/a>,/);
    expect(out).toMatch(/<\/a>\.$/);
  });
  test("empty input → empty string", () => {
    expect(renderRichText("")).toBe("");
    expect(renderRichText(null)).toBe("");
  });
});

describe("looksLikeHtml", () => {
  test("only text that starts with a tag counts as HTML", () => {
    expect(looksLikeHtml("<p>hi</p>")).toBe(true);
    expect(looksLikeHtml("  <div class='x'>")).toBe(true);
    expect(looksLikeHtml("Tolerance <1mm and >2mm")).toBe(false);
    expect(looksLikeHtml("")).toBe(false);
  });
});

describe("slugs / ids in URLs", () => {
  test("slugify produces safe, readable segments", () => {
    expect(slugify("App Download Drive!")).toBe("app-download-drive");
    expect(slugify("  --Weird__Name--  ")).toBe("weird-name");
    expect(slugify("")).toBe("item");
  });
  test("withSlug + idFromParam round-trip the numeric id", () => {
    const seg = withSlug(10, "Why Custody Transfer Demands Dual Measurement");
    expect(seg).toBe("10-why-custody-transfer-demands-dual-measurement");
    expect(idFromParam(seg)).toBe(10);
    expect(idFromParam("7")).toBe(7);
    expect(Number.isNaN(idFromParam("abc"))).toBe(true);
  });
});

describe("promotion type detection", () => {
  const types = [{ id: 1, name: "Social Media Campaign" }, { id: 2, name: "Email Campaign" }];
  test("email detection works for numeric and string ids", () => {
    expect(isEmailType(2, types)).toBe(true);
    expect(isEmailType("2", types)).toBe(true);
    expect(isEmailType(1, types)).toBe(false);
    expect(isEmailType("email", [])).toBe(true);
  });
  test("every non-email type is treated as social", () => {
    expect(isSocialType(1, types)).toBe(true);
    expect(isSocialType(2, types)).toBe(false);
    expect(isSocialType(999, types)).toBe(true);
  });
});
