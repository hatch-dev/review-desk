import { useState, useEffect, useRef } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { publicAPI, imageUrl } from "../services/api";
import { useDocumentHead } from "../hooks/useDocumentHead";
import Icon from "../components/Icon";
import PdfCarousel from "../components/PdfCarousel";
import EmailBody from "../components/EmailBody";
import brandLogo from "../assets/review-desk-whitebg.svg";
import { formatDate, formatDateTime, formatRelativeTime } from "../utils/helpers";
import { SlideContent, ExpandableText, SplitDescription } from "../components/RichCaption";
import { FaArrowLeft } from "react-icons/fa6";
import { BsGlobeAmericas } from "react-icons/bs";

function PromoStatusBadge({ status }) {
  const { statusConfig } = useApp();
  const config = statusConfig[status] || statusConfig.Draft;
  return <span className={`badge ${config.className}`}>{config.label}</span>;
}


function AutoplayVideo({ src }) {
  const videoRef = useRef(null);
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = true;
    const p = el.play();
    if (p && typeof p.catch === "function") p.catch(() => { });
  }, [src]);
  return <video ref={videoRef} src={src} controls autoPlay muted loop playsInline preload="auto" />;
}

// Same auto-height treatment as the logged-in page's CreativePreview: pasted
// HTML is measured directly via srcDoc, uploaded .html files are fetched as
// text first (so cross-origin S3 content becomes same-origin and measurable).
function AutoHeightHtmlPreview({ htmlCode, url }) {
  const iframeRef = useRef(null);
  const [fetchedHtml, setFetchedHtml] = useState(null);
  const [loading, setLoading] = useState(!htmlCode && !!url);
  const [height, setHeight] = useState(300);

  useEffect(() => {
    let alive = true;
    if (!htmlCode && url) {
      setLoading(true);
      fetch(url)
        .then((res) => res.text())
        .then((text) => { if (alive) setFetchedHtml(text); })
        .catch(() => { if (alive) setFetchedHtml("<p>Could not load this HTML file.</p>"); })
        .finally(() => { if (alive) setLoading(false); });
    }
    return () => { alive = false; };
  }, [htmlCode, url]);

  const doc = htmlCode || fetchedHtml;

  const resizeToContent = () => {
    try {
      const win = iframeRef.current?.contentWindow;
      const contentHeight = Math.max(
        win?.document?.body?.scrollHeight || 0,
        win?.document?.documentElement?.scrollHeight || 0
      );
      if (contentHeight) setHeight(contentHeight);
    } catch {
      // Cross-origin content we couldn't inline — keep the fallback height.
    }
  };

  if (loading) {
    return <div className="preview"><div className="empty">Loading preview…</div></div>;
  }

  return (
    <div className="preview mail-html-preview">
      <iframe
        ref={iframeRef}
        title="HTML Preview"
        style={{ width: "100%", height, border: "none", background: "#fff", display: "block" }}
        sandbox="allow-scripts allow-same-origin"
        srcDoc={doc || ""}
        onLoad={resizeToContent}
      />
    </div>
  );
}

// Read-only creative renderer — same visual treatment as the logged-in
// promotion page, just with no edit/upload/delete affordances.
function CreativePreview({ version }) {
  if (!version) return <div className="preview"><div className="empty">No creative uploaded yet.</div></div>;
  // A file-based version without a stored URL would render <img src=""> (broken
  // image + the browser re-requests the page) — show an empty state instead.
  if (["image", "video", "pdf"].includes(version.fileType) && !version.url) {
    return <div className="preview"><div className="empty">This file is not available.</div></div>;
  }

  if (version.fileType === "html") {
    return (
      <AutoHeightHtmlPreview
        htmlCode={version.htmlCode?.trim() || ""}
        url={!version.htmlCode?.trim() && version.url ? imageUrl(version.url) : null}
      />
    );
  }
  if (version.fileType === "image") {
    return (
      <div className="preview">
        <a href={imageUrl(version.url)} target="_blank" rel="noreferrer" title="Click to open full size">
          <img src={imageUrl(version.url)} alt={version.fileName} style={{ cursor: "zoom-in" }} />
        </a>
      </div>
    );
  }
  if (version.fileType === "video") {
    return <div className="preview preview-video"><AutoplayVideo src={imageUrl(version.url)} /></div>;
  }
  if (version.fileType === "pdf") {
    return (
      <div className="preview pdf-preview-wrap">
        <PdfCarousel url={imageUrl(version.url)} fileName={version.fileName} />
      </div>
    );
  }
  return <div className="preview"><div className="empty">Preview not available for this file type.</div></div>;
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
      <main className="public-promotion-page" >{children}</main>
    </div>
  );
}

export default function PublicPromotionPage() {
  const { token, promotionId, shareToken } = useParams();
  const navigate = useNavigate();
  const [promotion, setPromotion] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeVersionId, setActiveVersionId] = useState(null);

  // Two ways to land here:
  //  - Nested under a campaign share link: /share/campaign/:token/promotions/:promotionId
  //  - Standalone single-promotion share link: /share/promotion/:shareToken
  // Standalone mode has no campaign token, so there's no "back to campaign" link.
  const isStandalone = !!shareToken;

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const fetcher = isStandalone
      ? publicAPI.getPromotionByShareToken(shareToken)
      : publicAPI.getPromotion(promotionId, token);

    fetcher
      .then((data) => {
        if (!alive) return;
        setPromotion(data);
        setActiveVersionId(data.currentVersionId || data.versions?.[data.versions.length - 1]?.id || null);
      })
      .catch((e) => alive && setError(e.message || "This promotion isn't available via this share link."))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [token, promotionId, shareToken, isStandalone]);

  useDocumentHead(
    promotion ? promotion.title : "Shared promotion",
    promotion ? `${promotion.title} — shared via Review Desk.` : "A promotion shared via Review Desk."
  );

  const activeVersion = promotion?.versions?.find((v) => v.id === activeVersionId) || promotion?.versions?.[promotion.versions.length - 1];
  // Campaign admin can hide the Feedback box from the public (no-login) link.
  // Defaults to shown when the field is missing, so nothing changes for
  // older cached responses.
  const showFeedback = promotion?.feedbackEnabled !== false;

  const companyName = promotion?.companyName || promotion?.campaignName || "Company";
  const companyLogoSrc = promotion?.companyLogo ? imageUrl(promotion.companyLogo) : brandLogo;
  const postTimestampValue = activeVersion?.uploadedAt || promotion?.createdAt || promotion?.scheduledDate;
  const postTimestampLabel = formatRelativeTime(postTimestampValue);

  return (
    <PublicShell>
      {loading && <div className="empty">Loading shared promotion…</div>}
      {!loading && error && <div className="empty"><p>{error}</p></div>}

      {!loading && promotion && (
        <>
          {!isStandalone && (
            <button className="btn secondary" style={{ marginBottom: 14 }} onClick={() => navigate(`/share/campaign/${token}`)}>
              <span><FaArrowLeft /></span> Back to {promotion.campaignName || "campaign"}
            </button>
          )}

          <section className="page-head">
            <div>
              <h1>{promotion.title}</h1>
              <p className="muted">
                {promotion.campaignName || "—"}
                {promotion.type ? ` · ${promotion.type}` : ""}
                {" · "}Scheduled {formatDate(promotion.scheduledDate)}
              </p>
            </div>
            <PromoStatusBadge status={promotion.status} />
          </section>

          {promotion.description && (
            <div className="panel" style={{ padding: 16, marginBottom: 16 }}>
              <SplitDescription text={promotion.description} style={{ color: "#374151", fontSize: 14 }} />
            </div>
          )}

          {promotion.subjectLine && (
            <div className="panel" style={{ padding: 16, marginBottom: 16 }}>
              <strong>Subject line:</strong> <span className="muted">{promotion.subjectLine}</span>
            </div>
          )}

          {/* E-mail details (restored from the live build) */}
          {(promotion.mainContent || promotion.senderName || promotion.senderEmail || promotion.previewText) && (
            <div className="panel" style={{ padding: 16, marginBottom: 16 }}>
              {(promotion.senderName || promotion.senderEmail) && (
                <div style={{ marginBottom: 6 }}>
                  <strong>From:</strong>{" "}
                  <span className="muted">
                    {promotion.senderName || ""}
                    {promotion.senderEmail ? ` <${promotion.senderEmail}>` : ""}
                  </span>
                </div>
              )}
              {promotion.previewText && (
                <div style={{ marginBottom: 6 }}>
                  <strong>Preview text:</strong> <span className="muted">{promotion.previewText}</span>
                </div>
              )}
              {promotion.scheduledTime && (
                <div style={{ marginBottom: 6 }}>
                  <strong>Send time:</strong> <span className="muted">{promotion.scheduledTime}</span>
                </div>
              )}
              {promotion.mainContent && (
                <div style={{ marginTop: 10 }}>
                  <strong>Email body:</strong>
                  <div style={{ marginTop: 6 }}>
                    <EmailBody content={promotion.mainContent} />
                  </div>
                </div>
              )}
            </div>
          )}
          <div className="linkedin-post-card-wrapper">
            <div className="linkedin-post-card">
              <div className="left-linkedin-post">
                <div className="info-card">
                  <div className="company-logo">
                    <img src={companyLogoSrc} alt={companyName} />
                  </div>
                  <div className="company-name">
                    <h2>{companyName}</h2>
                  </div>
                  <div className="followers">
                    <p>xxx followers</p>
                  </div>
                </div>
              </div>

              <div className="right-linkedin-post">
                <div className="linkedin-post-header">
                  <img className="linkedin-post-logo" src={companyLogoSrc} alt={companyName} />
                  <div className="linkedin-post-author">
                    <strong>{companyName}</strong>
                    <span>xxx followers</span>
                    <span style={{ display: "flex", alignItems: "center", gap: 4 }} title={formatDateTime(postTimestampValue)}>
                      {postTimestampLabel} <BsGlobeAmericas />
                    </span>
                  </div>
                </div>

                <div className="linkedin-post-body">
                  {activeVersion?.caption ? (
                    <ExpandableText text={activeVersion.caption} clampLines={2} />
                  ) : (
                    <p className="muted" style={{ margin: 0, fontSize: 13 }}>No content added for this {activeVersion?.fileType || "post"} yet.</p>
                  )}
                </div>

                <div className="linkedin-post-media">
                  <CreativePreview version={activeVersion} />
                </div>

                {promotion.versions?.length > 1 && (
                  <div className="linkedin-post-versions">
                    {promotion.versions.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        className={`btn small ${v.id === activeVersion?.id ? "" : "secondary"}`}
                        onClick={() => setActiveVersionId(v.id)}
                      >
                        {v.fileType === "html" ? "HTML Version" : v.label || v.fileName}
                      </button>
                    ))}
                  </div>
                )}

                {activeVersion && (
                  <p className="linkedin-post-meta">
                    {/* {activeVersion.fileType === "html" ? "HTML Version" : activeVersion.fileName} · {formatDateTime(activeVersion.uploadedAt)} */}
                  </p>
                )}

              </div>



            </div>

            {showFeedback && (
              <div className="login-to-add-feedback">

                <aside className="panel">
                  <h2>Feedback</h2>
                  <div id="comments">
                    <a href="/review-desk/login">Login To Add Feedback</a>
                  </div>

                </aside>
              </div>
            )}
          </div>

        </>
      )}
    </PublicShell>
  );
}