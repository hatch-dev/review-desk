import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { useDocumentHead } from "../hooks/useDocumentHead";
import Icon from "../components/Icon";
import { FaArrowLeft } from "react-icons/fa6";
import { seoClientsAPI, seoTechnicalAPI } from "../services/api";
import { errorAlert, successAlert } from "../utils/alerts";
import { formatDateTime, idFromParam } from "../utils/helpers";
import { SeverityBadge } from "../components/SeoContentBadges";
import {
  UrlTypeBadge, IndexabilityBadge, StatusCodeBadge, CanonicalBadge, CRAWLABILITY_LABELS,
} from "../components/SeoTechnicalBadges";
import "../styles/seoContent.css";
import "../styles/seoTechnical.css";

function List({ items, empty = "None" }) {
  if (!items || !items.length) return <span className="muted">{empty}</span>;
  return (
    <ul className="content-link-list" style={{ margin: 0 }}>
      {items.map((x, i) => <li key={`${x}-${i}`}>{x}</li>)}
    </ul>
  );
}

// Technical detail for one URL
export default function SeoTechnicalUrlDetail() {
  const { clientId, projectId, urlId } = useParams();
  const parsedClientId = idFromParam(clientId);
  const parsedProjectId = idFromParam(projectId);
  const parsedUrlId = idFromParam(urlId);
  const navigate = useNavigate();
  const { getSeoProjectForClient } = useApp();

  const [client, setClient] = useState(null);
  const [project, setProject] = useState(null);
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [recrawling, setRecrawling] = useState(false);

  const backPath = `/seo/clients/${parsedClientId}/projects/${parsedProjectId}/technical`;

  const loadDetail = () => seoTechnicalAPI.url(parsedUrlId, parsedProjectId, parsedClientId)
    .then((d) => (d && d.seoProjectId === parsedProjectId ? d : null));

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setDetail(null);
    Promise.all([
      seoClientsAPI.getOne(parsedClientId),
      getSeoProjectForClient(parsedClientId, parsedProjectId),
      loadDetail(),
    ])
      .then(([c, p, d]) => { if (!cancelled) { setClient(c); setProject(p); setDetail(d); } })
      .catch((e) => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [parsedClientId, parsedProjectId, parsedUrlId]);

  useDocumentHead(detail ? `${detail.url} — Technical SEO` : "Technical SEO URL");

  const handleRecrawl = async () => {
    setRecrawling(true);
    try {
      await seoTechnicalAPI.recrawlUrl(parsedUrlId, { seoProjectId: parsedProjectId, clientId: parsedClientId });
      setDetail(await loadDetail());
      successAlert("URL re-checked");
    } catch (e) {
      errorAlert("Re-check failed", e.message || "Please try again.");
    } finally {
      setRecrawling(false);
    }
  };

  if (loading) return <div className="empty">Loading URL details…</div>;
  if (error) {
    return (
      <div className="empty" style={{ color: "var(--danger)" }}>
        {error}
        <div style={{ marginTop: 12 }}>
          <button type="button" className="btn secondary" onClick={() => navigate(backPath)}>Back to Technical SEO</button>
        </div>
      </div>
    );
  }
  if (!client || !project) return <div className="empty">Project not found for this client.</div>;
  if (!detail) return <div className="empty">URL not found for this project.</div>;

  const blocked = detail.urlType === "blocked";
  const isPage = detail.urlType === "page";
  const chain = detail.redirectChain || [];

  return (
    <>
      <section className="page-head">
        <div>
          <button type="button" className="link-action" onClick={() => navigate(backPath)} style={{ marginBottom: 8 }}>
            <span style={{ marginRight: 4 }}><FaArrowLeft /></span> Back to Technical SEO
          </button>
          <p className="muted">
            Client: <strong>{client.name}</strong>
            {" · "}
            Project: <strong>{project.name}</strong>
          </p>
        </div>
      </section>

      <div className="content-detail-head">
        <div style={{ minWidth: 0 }}>
          <h1>URL Details</h1>
          <p className="content-detail-url">
            <a href={detail.url} target="_blank" rel="noopener noreferrer">{detail.url}</a>
            {" "}<UrlTypeBadge type={detail.urlType} />
            {!detail.inLatestCrawl && <span className="muted"> · Not found in latest crawl</span>}
          </p>
        </div>
        <div className="content-toolbar">
          <button type="button" className="btn" onClick={handleRecrawl} disabled={recrawling || blocked} title={blocked ? "Blocked by robots.txt" : ""}>
            <Icon name="search" /> {recrawling ? "Re-checking…" : "Re-check URL"}
          </button>
        </div>
      </div>

      <section className="content-detail-grid">
        <article className="panel">
          <h2>Crawl Result</h2>
          <dl className="content-kv">
            <dt>URL</dt><dd>{detail.url}</dd>
            <dt>Status code</dt>
            <dd>{blocked ? <span className="muted">Not fetched (robots.txt)</span> : <StatusCodeBadge status={detail.httpStatus} statusClass={detail.statusClass} />}</dd>
            <dt>Final URL</dt><dd>{detail.finalUrl || "—"}</dd>
            {detail.urlType === "redirect" && (<><dt>Final status</dt><dd>{detail.finalStatus ?? "Not fetched"}</dd></>)}
            <dt>Crawlability</dt><dd>{CRAWLABILITY_LABELS[detail.crawlability] || detail.crawlability}</dd>
            <dt>Indexability</dt><dd><IndexabilityBadge value={detail.indexability} /></dd>
            {detail.fetchError && (<><dt>Error</dt><dd style={{ color: "var(--danger)" }}>{detail.fetchError}</dd></>)}
            <dt>Content type</dt><dd>{detail.contentType || "—"}</dd>
            <dt>Response time</dt><dd>{detail.responseTimeMs != null ? `${detail.responseTimeMs.toLocaleString()} ms` : "—"}</dd>
            <dt>Click depth</dt><dd>{detail.depth ?? "—"}</dd>
            <dt>Folder depth</dt><dd>{detail.pathDepth}</dd>
            <dt>Last crawled</dt><dd>{formatDateTime(detail.lastCrawledAt)}</dd>
            <dt>First seen</dt><dd>{formatDateTime(detail.firstSeenAt)}</dd>
          </dl>
        </article>

        <article className="panel">
          <h2>Indexability</h2>
          <dl className="content-kv">
            <dt>State</dt><dd><IndexabilityBadge value={detail.indexability} /></dd>
            <dt>Reasons</dt><dd><List items={detail.indexabilityReasons} empty={isPage ? "No blocking directives found" : "—"} /></dd>
            <dt>Robots meta</dt>
            <dd>
              {detail.robotsMetas?.length
                ? <List items={detail.robotsMetas.map((m) => `${m.name}: ${m.content}`)} />
                : <span className="muted">{isPage ? "Not present" : "—"}</span>}
            </dd>
            <dt>X-Robots-Tag</dt><dd>{detail.xRobotsTag || <span className="muted">{isPage ? "Not present" : "—"}</span>}</dd>
            <dt>noindex</dt><dd>{isPage ? (detail.noindex ? "Yes" : "No") : "—"}</dd>
            <dt>nofollow</dt><dd>{isPage ? (detail.nofollow ? "Yes" : "No") : "—"}</dd>
            <dt>Canonical</dt>
            <dd>{isPage ? <CanonicalBadge state={detail.canonicalStatus} /> : "—"}</dd>
            {isPage && (
              <>
                <dt>Canonical target</dt>
                <dd>{detail.canonicalTarget || <span className="muted">—</span>}</dd>
                <dt>Declared value(s)</dt>
                <dd><List items={detail.canonicalUrls} empty="No canonical tag found" /></dd>
                <dt>Raw href value(s)</dt>
                <dd><List items={detail.canonicalRaw} empty="—" /></dd>
                <dt>Target state</dt>
                <dd>{detail.canonicalTargetState || <span className="muted">—</span>}</dd>
              </>
            )}
          </dl>
          <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
            Based on this crawl only; it does not confirm Google's index status.
          </p>
        </article>
      </section>

      {chain.length > 0 && (
        <article className="panel content-section-gap">
          <h2>Redirect Chain ({chain.length} hop{chain.length > 1 ? "s" : ""})</h2>
          <ol className="tech-chain">
            {chain.map((c, i) => (
              <li key={i}>
                <span className="badge content-small content-http-redirect">{c.status}</span>
                <span className="tech-chain-url">{c.from}</span>
                <span className="muted">→</span>
                <span className="tech-chain-url">{c.to}</span>
              </li>
            ))}
          </ol>
          <p className="muted" style={{ fontSize: 12.5 }}>
            Final destination: <strong>{detail.finalUrl || "—"}</strong>
            {detail.finalStatus != null && <> (HTTP {detail.finalStatus})</>}
          </p>
        </article>
      )}

      <article className="panel content-section-gap">
        <h2>Detected Issues ({detail.issues.length})</h2>
        {!detail.issues.length ? (
          <p className="muted">No technical issues detected for this URL.</p>
        ) : (
          <ul className="content-issue-list">
            {detail.issues.map((i) => (
              <li key={i.id} className="content-issue">
                <div className="content-issue-top">
                  <SeverityBadge severity={i.severity} />
                  <strong>{i.title}</strong>
                  <span className="badge type content-small">{i.category}</span>
                </div>
                <div className="content-issue-detail">{i.description}</div>
                <div className="content-issue-rec">Recommendation: {i.recommendation}</div>
              </li>
            ))}
          </ul>
        )}
      </article>

      <section className="content-detail-grid">
        <article className="panel">
          <h2>Internal Links</h2>
          <dl className="content-kv content-section-gap">
            <dt>Linked from</dt><dd>{detail.inlinkCount.toLocaleString()} page(s)</dd>
            <dt>Links out</dt><dd>{isPage ? `${detail.internalLinkCount.toLocaleString()} internal URL(s)` : "—"}</dd>
          </dl>
          <strong>Sample linking pages</strong>
          <List items={detail.inlinkSamples} empty="No crawled page links here (start URL or discovered via redirect)" />
        </article>
        <article className="panel">
          <h2>URL Variants</h2>
          <p className="muted" style={{ fontSize: 12.5 }}>Other forms of this URL found in internal links (normalized to this URL).</p>
          <List items={detail.urlVariants} empty="No variants found" />
          <p className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>
            Linked with #fragments: {detail.fragmentLinks ? "Yes" : "No"}
          </p>
        </article>
      </section>
    </>
  );
}
