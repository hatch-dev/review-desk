import { useState, useEffect, useRef } from "react";
import { useParams, Link } from "react-router-dom";
import { publicAPI } from "../services/api";
import { useDocumentHead } from "../hooks/useDocumentHead";
import Icon from "../components/Icon";
import { PrototypeStatusBadge, PrototypeTypeBadge } from "../components/prototype/PrototypeCard";
import brandLogo from "../assets/review-desk-whitebg.svg";
import { formatDate } from "../utils/helpers";
import { IoPlayCircleOutline } from "react-icons/io5";

// Full-size, read-only render of the prototype's live content 
function PublicPrototypeContent({ p }) {
  const iframeRef = useRef(null);
  const [height, setHeight] = useState(480);

  const resizeToContent = () => {
    try {
      const win = iframeRef.current?.contentWindow;
      const contentHeight = Math.max(
        win?.document?.body?.scrollHeight || 0,
        win?.document?.documentElement?.scrollHeight || 0
      );
      if (contentHeight) setHeight(contentHeight);
    } catch {
      // Cross-origin content — keep the fallback height.
    }
  };

  if (p.type === "IMAGE" && p.fileUrl) {
    return (
      <div style={{ background: "#fff", textAlign: "center" }}>
        <img src={p.fileUrl} alt={p.name} style={{ maxWidth: "100%", display: "block", margin: "0 auto" }} />
      </div>
    );
  }
  if (p.type === "PDF" && p.fileUrl) {
    return (
      <iframe
        src={p.fileUrl}
        title={p.name}
        style={{ width: "100%", height: "80vh", border: "none", display: "block", background: "#fff" }}
      />
    );
  }
  if (p.type === "URL" && p.externalUrl) {
    return (
      <iframe
        src={p.externalUrl}
        title={p.name}
        style={{ width: "100%", height: "80vh", border: "none", display: "block", background: "#fff" }}
      />
    );
  }
  if (p.type === "HTML" && p.htmlCode) {
    return (
      <iframe
        ref={iframeRef}
        title={p.name}
        srcDoc={p.htmlCode}
        sandbox="allow-scripts allow-same-origin"
        style={{ width: "100%", height, border: "none", display: "block", background: "#fff" }}
        onLoad={resizeToContent}
      />
    );
  }
  return <div className="empty">No content yet.</div>;
}

// Opens the prototype's raw content in a new tab 
function openPublicPrototype(p) {
  if (p.type === "URL" && p.externalUrl) {
    window.open(p.externalUrl, "_blank", "noopener,noreferrer");
  } else if (p.type === "PDF" && p.fileUrl) {
    window.open(p.fileUrl, "_blank", "noopener,noreferrer");
  } else if (p.type === "IMAGE" && p.fileUrl) {
    window.open(p.fileUrl, "_blank", "noopener,noreferrer");
  } else {
    const win = window.open("", "_blank");
    if (win) {
      win.document.write(p.htmlCode || "<p>No content yet.</p>");
      win.document.close();
    }
  }
}

function PublicShell({ children }) {
  return (
    <div style={{ minHeight: "100vh", background: "var(--bg, #f5f6fa)" }}>
      <header style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "16px 24px", background: "#fff", borderBottom: "1px solid var(--border, #e5e7eb)",
      }}>
        <Link to="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}>
          <img src={brandLogo} alt="ReviewDesk" style={{ height: 28 }} />
        </Link>
        <span className="badge type" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Icon name="globe" /> Public view-only link
        </span>
      </header>
      <main style={{ maxWidth: 980, margin: "0 auto", padding: "24px" }}>{children}</main>
    </div>
  );
}

export default function PublicPrototypePage() {
  const { shareToken } = useParams();
  const [prototype, setPrototype] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    publicAPI.getPrototypeByShareToken(shareToken)
      .then((data) => { if (alive) setPrototype(data); })
      .catch((e) => alive && setError(e.message || "This share link is invalid, expired, or has been turned off."))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [shareToken]);

  useDocumentHead(
    prototype ? prototype.name : "Shared prototype",
    prototype ? `${prototype.name} — shared via Review Desk.` : "A prototype shared via Review Desk."
  );

  return (
    <PublicShell>
      {loading && <div className="empty">Loading shared prototype…</div>}
      {!loading && error && <div className="empty"><p>{error}</p></div>}

      {!loading && prototype && (
        <>
          <section className="page-head">
            <div>
              <h1>{prototype.name}</h1>
              <p className="muted">
                {prototype.clientName ? `${prototype.clientName} — ` : ""}
                {prototype.description || "No description yet."}
              </p>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <PrototypeTypeBadge type={prototype.type} />
              <PrototypeStatusBadge status={prototype.status} />
            </div>
          </section>

          <div className="panel" style={{ padding: 0, overflow: "hidden", marginBottom: 16 }}>
            <PublicPrototypeContent p={prototype} />
          </div>

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span className="muted" style={{ fontSize: 13 }}>
              {prototype.versionLabel ? `${prototype.versionLabel} · ` : ""}
              Last updated {formatDate(prototype.updatedAt || prototype.createdAt)}
            </span>
            <button type="button" className="btn" onClick={() => openPublicPrototype(prototype)}>
              <IoPlayCircleOutline size={16} /> Open in new tab
            </button>
          </div>
        </>
      )}
    </PublicShell>
  );
}