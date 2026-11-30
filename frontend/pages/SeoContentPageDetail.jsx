import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { useDocumentHead } from "../hooks/useDocumentHead";
import Icon from "../components/Icon";
import DataTable from "../components/DataTable";
import { FaArrowLeft } from "react-icons/fa6";
import { seoClientsAPI, seoContentAPI } from "../services/api";
import { errorAlert, successAlert } from "../utils/alerts";
import { formatDateTime, idFromParam } from "../utils/helpers";
import { ScoreBadge, SeverityBadge, HttpBadge, KindBadge, StatusSelect } from "../components/SeoContentBadges";
import "../styles/seoContent.css";

const SEVERITY_ORDER = { critical: 0, warning: 1, notice: 2 };
const LIST_LIMIT = 200;

function formatNumber(value) {
  return value == null ? "—" : Number(value).toLocaleString();
}

function Missing() {
  return <span className="muted">Not found</span>;
}

function LengthNote({ text, min, max }) {
  if (!text) return null;
  const len = text.length;
  const ok = len >= min && len <= max;
  return <span className="muted" style={{ fontSize: 12 }}> · {len} chars{ok ? "" : ` (recommended ${min}–${max})`}</span>;
}

function HeadingList({ label, items }) {
  return (
    <>
      <strong>{label} ({items.length})</strong>
      {items.length ? (
        <ol className="content-heading-list">
          {items.map((h, i) => <li key={i}>{h || <span className="muted">(empty)</span>}</li>)}
        </ol>
      ) : (
        <p className="muted" style={{ margin: "4px 0 12px" }}>None found</p>
      )}
    </>
  );
}

function LinkList({ label, links }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="content-section-gap">
      <button type="button" className="link-action" onClick={() => setOpen((v) => !v)} disabled={!links.length}>
        {label} ({links.length}) {links.length ? (open ? "▲" : "▼") : ""}
      </button>
      {open && (
        <ul className="content-link-list">
          {links.slice(0, LIST_LIMIT).map((l) => (
            <li key={l}><a href={l} target="_blank" rel="noopener noreferrer">{l}</a></li>
          ))}
          {links.length > LIST_LIMIT && <li className="muted">and {links.length - LIST_LIMIT} more</li>}
        </ul>
      )}
    </div>
  );
}

// Single page audit view
export default function SeoContentPageDetail() {
  const { clientId, projectId, pageId } = useParams();
  const parsedClientId = idFromParam(clientId);
  const parsedProjectId = idFromParam(projectId);
  const parsedPageId = idFromParam(pageId);
  const navigate = useNavigate();
  const { getSeoProjectForClient } = useApp();

  const [client, setClient] = useState(null);
  const [project, setProject] = useState(null);
  const [page, setPage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [recrawling, setRecrawling] = useState(false);
  const [savingStatus, setSavingStatus] = useState(false);
  const [showContent, setShowContent] = useState(false);

  const contentPath = `/seo/clients/${parsedClientId}/projects/${parsedProjectId}/content`;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setPage(null);
    Promise.all([
      seoClientsAPI.getOne(parsedClientId),
      getSeoProjectForClient(parsedClientId, parsedProjectId),
      seoContentAPI.page(parsedPageId, parsedProjectId, parsedClientId),
    ])
      .then(([c, p, detail]) => {
        if (cancelled) return;
        setClient(c);
        setProject(p);
        if (detail && detail.seoProjectId === parsedProjectId) setPage(detail);
      })
      .catch((e) => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [parsedClientId, parsedProjectId, parsedPageId]);

  useDocumentHead(page ? `${page.title || page.url} — Content Audit` : "Content Audit");

  const handleStatus = async (status) => {
    setSavingStatus(true);
    try {
      const updated = await seoContentAPI.updateStatus(page.id, {
        seoProjectId: parsedProjectId,
        clientId: parsedClientId,
        status,
      });
      setPage((prev) => ({ ...prev, status: updated.status }));
    } catch (e) {
      errorAlert("Status update failed", e.message);
    } finally {
      setSavingStatus(false);
    }
  };

  const handleRecrawl = async () => {
    setRecrawling(true);
    try {
      const detail = await seoContentAPI.recrawlPage(page.id, { seoProjectId: parsedProjectId, clientId: parsedClientId });
      if (detail && detail.seoProjectId === parsedProjectId) setPage(detail);
      successAlert("Page re-crawled");
    } catch (e) {
      errorAlert("Re-crawl failed", e.message || "Please try again.");
    } finally {
      setRecrawling(false);
    }
  };

  if (loading) return <div className="empty">Loading page audit…</div>;
  if (error) {
    return (
      <div className="empty" style={{ color: "var(--danger)" }}>
        {error}
        <div style={{ marginTop: 12 }}>
          <button type="button" className="btn secondary" onClick={() => navigate(contentPath)}>Back to Content</button>
        </div>
      </div>
    );
  }
  if (!client || !project) return <div className="empty">Project not found for this client.</div>;
  if (!page) return <div className="empty">Page not found for this project.</div>;

  const issues = [...(page.issues || [])].sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9));
  const deductions = issues.filter((i) => i.deduction > 0);
  const broken = page.brokenInternalLinks || [];
  const redirectChain = page.redirectChain || [];
  const isContent = page.kind === "content";

  return (
    <>
      <section className="page-head">
        <div>
          <button type="button" className="link-action" onClick={() => navigate(contentPath)} style={{ marginBottom: 8 }}>
            <span style={{ marginRight: 4 }}><FaArrowLeft /></span> Back to Content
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
          <h1>{isContent ? page.title || "Untitled page" : page.kind === "redirect" ? "Redirect URL" : "Error URL"}</h1>
          <p className="content-detail-url">
            <a href={page.url} target="_blank" rel="noopener noreferrer">{page.url}</a> <KindBadge kind={page.kind} /> <HttpBadge row={page} />
            {!page.inLatestCrawl && <span className="muted"> · Not found in latest crawl</span>}
          </p>
        </div>
        <div className="content-toolbar">
          {isContent && <StatusSelect value={page.status} disabled={savingStatus} onChange={handleStatus} />}
          <button type="button" className="btn" onClick={handleRecrawl} disabled={recrawling}>
            <Icon name="search" /> {recrawling ? "Re-crawling…" : "Re-crawl Page"}
          </button>
        </div>
      </div>

      <section className="content-detail-grid">
        {isContent ? (
          <article className="panel">
            <h2>Content Score</h2>
            <div className="content-score-card">
              <span className="content-score-big">{page.score == null ? "—" : page.score}</span>
              <div>
                <ScoreBadge score={page.score} />
                <p className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>
                  {page.score == null
                    ? "Only successful HTML pages are scored."
                    : `Starts at ${page.scoreMethod?.base ?? 100} and subtracts points for each detected issue.`}
                </p>
              </div>
            </div>
            {page.score != null && (
              <ul className="content-score-list">
                {deductions.length ? deductions.map((i, idx) => (
                  <li key={`${i.code}-${idx}`}><span>{i.title}</span><strong>−{i.deduction}</strong></li>
                )) : <li><span className="muted">No deductions</span></li>}
              </ul>
            )}
            <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
              {page.scoreMethod?.note || "Internal content health score. Not a Google ranking score."}
            </p>
          </article>
        ) : (
          <article className="panel">
            <h2>Crawl Result</h2>
            <p><KindBadge kind={page.kind} /></p>
            <p className="content-issue-detail" style={{ marginTop: 8 }}>
              {page.errorReason || (page.kind === "redirect" ? `Redirects to ${page.finalUrl}` : "No reason recorded")}
            </p>
            <p className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>
              {page.kind === "redirect"
                ? "Redirects are not content pages, so no content audit or score is calculated."
                : "Errors are not content pages, so no content audit or score is calculated."}
            </p>
            {page.kind === "redirect" && (
              <p className="content-issue-rec">Recommendation: update internal links to point directly to the final URL.</p>
            )}
            {page.kind === "error" && (
              <p className="content-issue-rec">Recommendation: fix or restore this URL, or remove internal links pointing to it.</p>
            )}
          </article>
        )}

        <article className="panel">
          <h2>Response</h2>
          <dl className="content-kv">
            <dt>URL</dt><dd>{page.url}</dd>
            <dt>Type</dt><dd><KindBadge kind={page.kind} /></dd>
            <dt>HTTP status</dt><dd>{page.httpStatus ?? <span style={{ color: "var(--danger)" }}>No response</span>}</dd>
            <dt>Final URL</dt><dd>{page.finalUrl || "—"}</dd>
            {page.isRedirect && (<><dt>Final status</dt><dd>{page.finalStatus ?? "Not fetched"}</dd></>)}
            {!isContent && page.errorReason && (<><dt>Reason</dt><dd style={{ color: page.kind === "error" ? "var(--danger)" : undefined }}>{page.errorReason}</dd></>)}
            {redirectChain.length > 0 && (
              <>
                <dt>Redirects</dt>
                <dd>{redirectChain.map((r, i) => <div key={i}>{r.status}: {r.from} → {r.to}</div>)}</dd>
              </>
            )}
            <dt>Content type</dt><dd>{page.contentType || "—"}</dd>
            <dt>Response time</dt><dd>{page.responseTimeMs != null ? `${formatNumber(page.responseTimeMs)} ms` : "—"}</dd>
            <dt>Crawl depth</dt><dd>{page.depth ?? "—"}</dd>
            <dt>Last crawled</dt><dd>{formatDateTime(page.lastCrawledAt)}</dd>
            <dt>First seen</dt><dd>{formatDateTime(page.firstSeenAt)}</dd>
          </dl>
        </article>
      </section>

      {isContent && (
      <article className="panel content-section-gap">
        <h2>Issues &amp; Recommendations ({issues.length})</h2>
        {issues.length === 0 ? (
          <p className="muted">No issues detected on this page.</p>
        ) : (
          <ul className="content-issue-list">
            {issues.map((i, idx) => (
              <li key={`${i.code}-${idx}`} className="content-issue">
                <div className="content-issue-top">
                  <SeverityBadge severity={i.severity} />
                  <strong>{i.title}</strong>
                  {i.deduction > 0 && <span className="muted" style={{ fontSize: 12 }}>−{i.deduction} pts</span>}
                </div>
                <div className="content-issue-detail">{i.detail}</div>
                {i.recommendation && <div className="content-issue-rec">Recommendation: {i.recommendation}</div>}
              </li>
            ))}
          </ul>
        )}
      </article>
      )}

      {isContent && page.hasExtraction ? (
        <>
          <section className="content-detail-grid">
            <article className="panel">
              <h2>Meta</h2>
              <dl className="content-kv">
                <dt>Title</dt>
                <dd>{page.title ? <>{page.title}<LengthNote text={page.title} min={30} max={60} /></> : <Missing />}</dd>
                <dt>Meta description</dt>
                <dd>{page.metaDescription ? <>{page.metaDescription}<LengthNote text={page.metaDescription} min={70} max={160} /></> : <Missing />}</dd>
                <dt>Canonical</dt><dd>{page.canonicalUrl || <Missing />}</dd>
                <dt>Meta robots</dt><dd>{page.metaRobots || <Missing />}</dd>
              </dl>
            </article>

            <article className="panel">
              <h2>Headings</h2>
              <HeadingList label="H1" items={page.h1List || []} />
              <HeadingList label="H2" items={page.h2List || []} />
              <HeadingList label="H3" items={page.h3List || []} />
            </article>
          </section>

          <section className="content-detail-grid">
            <article className="panel">
              <h2>Content</h2>
              <dl className="content-kv">
                <dt>Word count</dt><dd>{formatNumber(page.wordCount)}</dd>
                <dt>Content area</dt>
                <dd>{page.contentSource === "body" ? "Page body (header, nav and footer removed)" : `<${page.contentSource === "role-main" ? "role=main" : page.contentSource}> element`}</dd>
                {page.truncated && (<><dt>Note</dt><dd>Page HTML was larger than the read limit.</dd></>)}
              </dl>
              <button type="button" className="link-action" style={{ marginTop: 10 }} onClick={() => setShowContent((v) => !v)} disabled={!page.mainContent}>
                {showContent ? "Hide extracted content ▲" : "Show extracted content ▼"}
              </button>
              {showContent && page.mainContent && <div className="content-main-text">{page.mainContent}</div>}
            </article>

            <article className="panel">
              <h2>Links &amp; Images</h2>
              <dl className="content-kv content-section-gap">
                <dt>Internal links</dt><dd>{formatNumber(page.internalLinkCount)}</dd>
                <dt>External links</dt><dd>{formatNumber(page.externalLinkCount)}</dd>
                <dt>Broken internal</dt>
                <dd style={broken.length ? { color: "var(--danger)", fontWeight: 600 } : undefined}>{formatNumber(broken.length)}</dd>
                <dt>Images</dt><dd>{formatNumber(page.imageCount)}</dd>
                <dt>Missing alt</dt>
                <dd style={page.imagesMissingAlt ? { color: "var(--warning)", fontWeight: 600 } : undefined}>{formatNumber(page.imagesMissingAlt)}</dd>
              </dl>
              {broken.length > 0 && (
                <div className="content-section-gap">
                  <strong>Broken internal links</strong>
                  <ul className="content-link-list">
                    {broken.map((b) => (
                      <li key={b.url}>
                        <a href={b.url} target="_blank" rel="noopener noreferrer">{b.url}</a>
                        {" — "}{b.status != null ? `HTTP ${b.status}` : b.error || "Error"}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <LinkList label="Internal links" links={page.internalLinks || []} />
              <LinkList label="External links" links={page.externalLinks || []} />
              <p className="muted" style={{ fontSize: 12 }}>
                Broken links are only confirmed for internal URLs that were crawled.
              </p>
            </article>
          </section>
        </>
      ) : (
        <article className="panel content-section-gap">
          <p className="muted">
            {isContent
              ? "No page content was stored for this URL. Re-crawl the page to refresh its data."
              : `No content data is stored because this URL ${page.kind === "redirect" ? "redirects to another URL" : "did not return an HTTP 200 HTML page"}.`}
          </p>
        </article>
      )}

      <article className="panel">
        <h2>Crawl History</h2>
        <DataTable
          columns={[
            { key: "crawledAt", header: "Crawled", render: (h) => formatDateTime(h.crawledAt) },
            {
              key: "kind",
              header: "Type",
              render: (h) => (h.kind ? <KindBadge kind={h.kind} /> : <span className="muted">—</span>),
            },
            { key: "httpStatus", header: "HTTP", render: (h) => h.httpStatus ?? "No response" },
            { key: "score", header: "Score", render: (h) => <ScoreBadge score={h.score} /> },
            { key: "issueCount", header: "Issues", render: (h) => formatNumber(h.issueCount) },
            { key: "wordCount", header: "Words", render: (h) => formatNumber(h.wordCount) },
            {
              key: "title",
              header: "Title",
              render: (h) => (h.title ? <span className="content-truncate" title={h.title}>{h.title}</span> : <span className="muted">—</span>),
            },
            {
              key: "changed",
              header: "Content Changed",
              render: (h) => (h.contentChanged == null ? "—" : h.contentChanged ? "Yes" : "No"),
            },
          ]}
          data={page.history || []}
          itemLabel="crawls"
          pageSize={5}
          hideViewToggle
          emptyMessage="No crawl history yet."
        />
      </article>
    </>
  );
}
