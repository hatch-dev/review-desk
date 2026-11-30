import { useState, useEffect, useRef } from "react";
import { renderRichText, looksLikeHtml } from "../utils/helpers";

// Caption formatting — renders **bold** and real line breaks for plain text,
// or raw markup as-is when the content already looks like HTML.
export function SlideContent({ text, style }) {
  if (!text) return null;
  const isHtml = looksLikeHtml(text);
  const html = isHtml ? text : renderRichText(text);
  return <div style={{ margin: 0, lineHeight: 1.6, ...style }} dangerouslySetInnerHTML={{ __html: html }} />;
}

// Same rendering as SlideContent, but truncates the text itself (measured
// against the real rendered width/font) so "…more" sits inline right after
// the last visible word — matching LinkedIn's read-more affordance — instead
// of appearing as a separate line below the clamped block.
export function ExpandableText({ text, style, clampLines = 2 }) {
  const [expanded, setExpanded] = useState(false);
  const [cutoff, setCutoff] = useState(null); // null = fits fully, no truncation needed
  const containerRef = useRef(null);
  const isHtml = text ? looksLikeHtml(text) : false;

  useEffect(() => {
    if (!text || isHtml) { setCutoff(null); return; }
    const container = containerRef.current;
    if (!container) return;

    const measure = () => {
      const computed = window.getComputedStyle(container);
      const lineHeight = parseFloat(computed.lineHeight) || 20;
      const maxHeight = lineHeight * clampLines + 1;

      const measurer = document.createElement("div");
      measurer.style.position = "absolute";
      measurer.style.visibility = "hidden";
      measurer.style.left = "-9999px";
      measurer.style.width = container.clientWidth + "px";
      measurer.style.font = computed.font;
      measurer.style.lineHeight = computed.lineHeight;
      document.body.appendChild(measurer);

      measurer.innerHTML = renderRichText(text);
      if (measurer.scrollHeight <= maxHeight) {
        setCutoff(null);
        document.body.removeChild(measurer);
        return;
      }

      // Binary search the longest prefix (plus a trailing "… more" affordance)
      // that still fits within the allowed height.
      let lo = 0, hi = text.length, best = 0;
      while (lo <= hi) {
        const mid = Math.floor((lo + hi) / 2);
        measurer.innerHTML = renderRichText(text.slice(0, mid).trimEnd()) + "&hellip;&nbsp;more";
        if (measurer.scrollHeight <= maxHeight) { best = mid; lo = mid + 1; } else { hi = mid - 1; }
      }
      document.body.removeChild(measurer);
      setCutoff(best);
    };

    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [text, isHtml, clampLines]);

  if (!text) return null;

  if (isHtml) {
    // Raw embedded HTML can't be safely character-truncated (would break
    // tags), so it always renders in full.
    return <div ref={containerRef} style={{ margin: 0, lineHeight: 1.6, ...style }} dangerouslySetInnerHTML={{ __html: text }} />;
  }

  const showToggle = cutoff !== null;
  const visibleText = expanded || !showToggle ? text : text.slice(0, cutoff).trimEnd();

  return (
    <div ref={containerRef} style={{ margin: 0, lineHeight: 1.6, ...style }}>
      <span dangerouslySetInnerHTML={{ __html: renderRichText(visibleText) }} />
      {showToggle && !expanded && (
        <>
          &hellip;{" "}
          <button
            type="button"
            onClick={() => setExpanded(true)}
            style={{ background: "none", border: "none", padding: 0, color: "#0a66c2", fontWeight: 600, fontSize: "inherit", cursor: "pointer" }}
          >
            more
          </button>
        </>
      )}
      {showToggle && expanded && (
        <>
          {" "}
          <button
            type="button"
            onClick={() => setExpanded(false)}
            style={{ background: "none", border: "none", padding: 0, color: "#0a66c2", fontWeight: 600, fontSize: "inherit", cursor: "pointer" }}
          >
            See less
          </button>
        </>
      )}
    </div>
  );
}

// Same rendering as SlideContent, clamped to `lines` lines with a
// "Show more" / "Show less" toggle. Works for plain text and HTML captions
// (CSS line-clamp, so markup is never cut mid-tag). The toggle only appears
// when the text actually overflows; re-checks when the width changes.
export function ClampedText({ text, lines = 3, style }) {
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const bodyRef = useRef(null);
  const html = text ? (looksLikeHtml(text) ? text : renderRichText(text)) : "";

  useEffect(() => { setExpanded(false); }, [text]);

  useEffect(() => {
    const el = bodyRef.current;
    if (!el || expanded) return;
    const check = () => setOverflowing(el.scrollHeight > el.clientHeight + 1);
    check();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(check) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [html, lines, expanded]);

  if (!text) return null;

  return (
    <div className="clamped-text" style={style}>
      <div
        ref={bodyRef}
        className={`clamped-text-body${expanded ? "" : " is-clamped"}`}
        style={{ "--clamp-lines": lines }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {(overflowing || expanded) && (
        <button
          type="button"
          className="clamped-text-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}

// Renders the full description text as a single block
export function SplitDescription({ text, style }) {
  if (!text) return null;
  const isHtml = looksLikeHtml(text);
  const html = isHtml ? text : renderRichText(text);
  return <div style={{ margin: 0, lineHeight: 1.6, ...style }} dangerouslySetInnerHTML={{ __html: html }} />;
}