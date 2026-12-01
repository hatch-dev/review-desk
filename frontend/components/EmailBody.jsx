// Renders an e-mail promotion's body (restored from the live build).
// Plain text keeps its line breaks; HTML is shown in a sandboxed iframe
// (no scripts) that grows to fit its content.
import { useRef, useState } from "react";
import { looksLikeHtml } from "../utils/helpers";

export default function EmailBody({ content }) {
  const frameRef = useRef(null);
  const [height, setHeight] = useState(120);
  const body = (content || "").trim();
  if (!body) return null;

  if (!looksLikeHtml(body)) {
    return (
      <div className="mail-body-text" style={{ whiteSpace: "pre-wrap" }}>
        {body}
      </div>
    );
  }

  const fitToContent = () => {
    try {
      const doc = frameRef.current?.contentDocument;
      const h = Math.max(doc?.body?.scrollHeight || 0, doc?.documentElement?.scrollHeight || 0);
      if (h) setHeight(h);
    } catch {
      /* cross-origin or not ready — keep the default height */
    }
  };

  return (
    <iframe
      ref={frameRef}
      title="Email body"
      className="mail-body-html"
      style={{ width: "100%", height, border: "none", background: "#fff", display: "block" }}
      sandbox="allow-same-origin"
      srcDoc={body}
      onLoad={fitToContent}
    />
  );
}
