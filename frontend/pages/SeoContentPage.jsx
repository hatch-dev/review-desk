import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { useDocumentHead } from "../hooks/useDocumentHead";
import Icon from "../components/Icon";
import DataTable, { RowActionsMenu } from "../components/DataTable";
import { FaArrowLeft } from "react-icons/fa6";
import { seoClientsAPI, seoContentAPI } from "../services/api";
import { errorAlert, successAlert } from "../utils/alerts";
import { formatDateTime, idFromParam } from "../utils/helpers";
import {
  CONTENT_PAGE_STATUSES, ScoreBadge, SeverityBadge, HttpBadge, KindBadge, StatusSelect, splitUrl,
} from "../components/SeoContentBadges";
import "../styles/seoContent.css";

const POLL_MS = 3000;
const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

const SORT_OPTIONS = [
  { value: "url:asc", label: "URL (A–Z)" },
  { value: "score:asc", label: "Score (low → high)" },
  { value: "score:desc", label: "Score (high → low)" },
  { value: "issues:desc", label: "Most issues" },
  { value: "wordCount:asc", label: "Word count (low → high)" },
  { value: "wordCount:desc", label: "Word count (high → low)" },
  { value: "lastCrawled:desc", label: "Recently crawled" },
];

const ISSUE_SORT_OPTIONS = [
  { value: "url:asc", label: "URL (A–Z)" },
  { value: "httpStatus:asc", label: "HTTP status" },
  { value: "lastCrawled:desc", label: "Recently crawled" },
];

const INITIAL_FILTERS = { status: "", issue: "", scoreBand: "", presence: "", sort: "url:asc", kind: "issues" };

function countOrDash(value) {
  return value == null ? "—" : Number(value).toLocaleString();
}

function formatNumber(value) {
  return value == null ? "—" : Number(value).toLocaleString();
}

function CrawlHistoryModal({ seoProjectId, clientId, onClose }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    seoContentAPI.crawls(seoProjectId, clientId)
      .then((data) => {
        if (!cancelled) setItems((Array.isArray(data) ? data : []).filter((c) => c.seoProjectId === seoProjectId));
      })
      .catch((e) => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [seoProjectId, clientId]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal content-history-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2><Icon name="history" /> Crawl History</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="modal-body">
          {loading ? (
            <p className="muted">Loading history…</p>
          ) : error ? (
            <p style={{ color: "var(--danger)" }}>{error}</p>
          ) : items.length === 0 ? (
            <p className="muted">No crawls yet.</p>
          ) : (
            <DataTable
              columns={[
                { key: "startedAt", header: "Started", render: (c) => formatDateTime(c.startedAt) },
                { key: "status", header: "Status", render: (c) => <CrawlStatusBadge status={c.status} /> },
                { key: "content", header: "Content Pages", render: (c) => countOrDash(c.pagesContent) },
                { key: "redirects", header: "Redirects", render: (c) => countOrDash(c.pagesRedirect) },
                { key: "errors", header: "Errors", render: (c) => countOrDash(c.pagesError) },
                {
                  key: "note",
                  header: "Note",
                  render: (c) => c.errorMessage || (c.limitReached ? `Stopped at ${c.maxPages}-page limit` : "—"),
                },
              ]}
              data={items}
              itemLabel="crawls"
              pageSize={10}
              hideViewToggle
            />
          )}
        </div>
        <div className="modal-foot">
          <button type="button" className="btn secondary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

function CrawlStatusBadge({ status }) {
  const map = {
    running: "content-sev-notice",
    queued: "content-sev-notice",
    completed: "content-score-good",
    failed: "content-sev-critical",
  };
  const label = status ? status.charAt(0).toUpperCase() + status.slice(1) : "—";
  return <span className={`badge content-small ${map[status] || "content-score-none"}`}>{label}</span>;
}

function CrawlStatusCard({ activeCrawl, latestCrawl, starting, metrics }) {
  if (activeCrawl) {
    const target = Math.min(activeCrawl.pagesDiscovered || 0, activeCrawl.maxPages || 0);
    const saving = activeCrawl.pagesSaved > 0;
    const pct = saving
      ? Math.round((activeCrawl.pagesSaved / Math.max(activeCrawl.pagesCrawled - (activeCrawl.pagesNonHtml || 0), 1)) * 100)
      : target ? Math.round((activeCrawl.pagesCrawled / target) * 100) : 0;
    return (
      <article className="panel content-crawl-card">
        <div className="content-crawl-meta">
          <strong><span className="content-spinner" />{saving ? "Saving and auditing pages…" : "Crawling website…"}</strong>
          <span className="muted">
            {saving
              ? `${formatNumber(activeCrawl.pagesSaved)} URLs saved`
              : `${formatNumber(activeCrawl.pagesCrawled)} URLs fetched · ${formatNumber(activeCrawl.pagesDiscovered)} discovered (limit ${formatNumber(activeCrawl.maxPages)})`}
            {" · started "}{formatDateTime(activeCrawl.startedAt)}
          </span>
        </div>
        <div className="seo-progress-row content-crawl-progress">
          <div className="seo-progress-track large">
            <div className="seo-progress-fill" style={{ width: `${Math.min(100, pct)}%` }} />
          </div>
          <span className="seo-progress-value">{Math.min(100, pct)}%</span>
        </div>
        <p className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>
          Discovered pages keep growing while the crawler follows links, so progress can move backwards.
        </p>
      </article>
    );
  }
  if (starting) {
    return (
      <article className="panel content-crawl-card">
        <strong><span className="content-spinner" />Starting crawl…</strong>
      </article>
    );
  }
  if (!latestCrawl) return null;
  const hasOwnCounts = latestCrawl.pagesContent != null;
  const counts = hasOwnCounts
    ? { content: latestCrawl.pagesContent, redirects: latestCrawl.pagesRedirect, errors: latestCrawl.pagesError }
    : latestCrawl.status === "completed" && metrics
      ? { content: metrics.contentPages, redirects: metrics.redirects, errors: metrics.errors }
      : null;
  return (
    <article className="panel content-crawl-card">
      <div className="content-crawl-row">
        <div className="content-crawl-meta">
          <span>
            Last crawl <CrawlStatusBadge status={latestCrawl.status} />
            {" "}{formatDateTime(latestCrawl.finishedAt || latestCrawl.startedAt)}
          </span>
          {latestCrawl.status === "completed" && counts && (
            <span className="content-crawl-counts">
              <span>Content Pages: <strong>{countOrDash(counts.content)}</strong></span>
              <span>Redirects: <strong>{countOrDash(counts.redirects)}</strong></span>
              <span>Errors: <strong>{countOrDash(counts.errors)}</strong></span>
              {latestCrawl.pagesNonHtml != null && (
                <span>Non-HTML skipped: <strong>{countOrDash(latestCrawl.pagesNonHtml)}</strong></span>
              )}
              {latestCrawl.skippedRobots > 0 && (
                <span>Blocked by robots.txt: <strong>{countOrDash(latestCrawl.skippedRobots)}</strong></span>
              )}
            </span>
          )}
          {latestCrawl.limitReached && (
            <span className="muted">
              Crawl stopped at the {formatNumber(latestCrawl.maxPages)}-URL limit, so some pages may not be included.
            </span>
          )}
        </div>
      </div>
      {latestCrawl.status === "failed" && latestCrawl.errorMessage && (
        <p className="content-crawl-error" role="alert">{latestCrawl.errorMessage}</p>
      )}
    </article>
  );
}

// Project-scoped Content section page
export default function SeoContentPage() {
  const { clientId, projectId } = useParams();
  const parsedClientId = idFromParam(clientId);
  const parsedProjectId = idFromParam(projectId);
  const navigate = useNavigate();
  const { getSeoProjectForClient } = useApp();

  const [client, setClient] = useState(null);
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [summary, setSummary] = useState(null);
  const [summaryError, setSummaryError] = useState("");
  const [starting, setStarting] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [tableLoading, setTableLoading] = useState(false);
  const [tableError, setTableError] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [view, setView] = useState("content");
  const [savingId, setSavingId] = useState(null);

  const tableReq = useRef(0);

  const basePath = `/seo/clients/${parsedClientId}/projects/${parsedProjectId}`;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setClient(null);
    setProject(null);
    setSummary(null);
    Promise.all([
      seoClientsAPI.getOne(parsedClientId),
      getSeoProjectForClient(parsedClientId, parsedProjectId),
    ])
      .then(([c, p]) => { if (!cancelled) { setClient(c); setProject(p); } })
      .catch((e) => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [parsedClientId, parsedProjectId]);

  useDocumentHead(
    project ? `${project.name} — Content` : "Content",
    project && client ? `Content audit for ${project.name} (${client.name}).` : undefined
  );

  const projectReady = Boolean(project && project.id === parsedProjectId);

  const loadSummary = useCallback(async () => {
    try {
      const data = await seoContentAPI.summary(parsedProjectId, parsedClientId);
      if (data?.project?.id !== parsedProjectId) return null;
      setSummary(data);
      setSummaryError("");
      return data;
    } catch (e) {
      setSummaryError(e.message);
      return null;
    }
  }, [parsedProjectId, parsedClientId]);

  const loadPages = useCallback(async () => {
    const reqId = ++tableReq.current;
    setTableLoading(true);
    setTableError("");
    const isContent = view === "content";
    const [sort, dir] = filters.sort.split(":");
    try {
      const data = await seoContentAPI.pages({
        seoProjectId: parsedProjectId,
        clientId: parsedClientId,
        kind: isContent ? "content" : filters.kind,
        page,
        pageSize,
        search,
        status: isContent ? filters.status : "",
        issue: isContent ? filters.issue : "",
        scoreBand: isContent ? filters.scoreBand : "",
        presence: filters.presence,
        sort,
        dir,
      });
      if (reqId !== tableReq.current) return;
      const items = (data?.items || []).filter((r) => r.seoProjectId === parsedProjectId);
      setRows(items);
      setTotal(data?.total || 0);
    } catch (e) {
      if (reqId === tableReq.current) setTableError(e.message);
    } finally {
      if (reqId === tableReq.current) setTableLoading(false);
    }
  }, [parsedProjectId, parsedClientId, page, pageSize, search, filters, view]);

  useEffect(() => {
    if (projectReady) loadSummary();
  }, [projectReady, loadSummary]);

  useEffect(() => {
    if (projectReady) loadPages();
  }, [projectReady, loadPages]);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  const activeCrawl = summary?.activeCrawl || null;

  // Poll while crawl is running
  useEffect(() => {
    if (!activeCrawl) return undefined;
    const watchId = activeCrawl.id;
    const timer = setInterval(async () => {
      const data = await loadSummary();
      if (!data || data.activeCrawl) return;
      const finished = data.latestCrawl;
      loadPages();
      if (finished && finished.id === watchId) {
        if (finished.status === "completed") {
          successAlert("Crawl complete", `${finished.pagesSaved} pages saved.`);
        } else if (finished.status === "failed") {
          errorAlert("Crawl failed", finished.errorMessage || "The crawl did not finish.");
        }
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [activeCrawl?.id, loadSummary, loadPages]);

  const handleCrawl = async () => {
    if (starting || activeCrawl) return;
    setStarting(true);
    try {
      await seoContentAPI.startCrawl({ seoProjectId: parsedProjectId, clientId: parsedClientId });
      await loadSummary();
    } catch (e) {
      errorAlert("Could not start crawl", e.message || "Please try again.");
      await loadSummary();
    } finally {
      setStarting(false);
    }
  };

  const updateFilter = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  };

  const switchView = (next, kind = "issues") => {
    setView(next);
    setFilters({ ...INITIAL_FILTERS, kind });
    setSearchInput("");
    setSearch("");
    setPage(1);
  };

  const handleStatusChange = async (row, status) => {
    if (status === row.status) return;
    setSavingId(row.id);
    try {
      const updated = await seoContentAPI.updateStatus(row.id, {
        seoProjectId: parsedProjectId,
        clientId: parsedClientId,
        status,
      });
      setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, status: updated.status } : r)));
      loadSummary();
    } catch (e) {
      errorAlert("Status update failed", e.message);
    } finally {
      setSavingId(null);
    }
  };

  const openDetail = (row) => navigate(`${basePath}/content/${row.id}`);

  const metrics = summary?.metrics;
  const issueCounts = summary?.issueCounts || {};
  const statCards = useMemo(() => {
    if (!metrics) return [];
    return [
      { key: "content", label: "Content Pages", value: metrics.contentPages, icon: "file", view: "content", filter: "" },
      { key: "redirects", label: "Redirects", value: metrics.redirects, icon: "link", view: "issues", kind: "redirect" },
      { key: "errors", label: "Errors", value: metrics.errors, icon: "alert", view: "issues", kind: "error" },
      { key: "issues", label: "Pages With Issues", value: metrics.pagesWithIssues, icon: "alert", view: "content", filter: "any" },
      {
        key: "score",
        label: "Average Score",
        value: metrics.averageScore == null ? "—" : metrics.averageScore,
        icon: "chart",
        sub: metrics.scoredPages ? `from ${metrics.scoredPages} content pages` : "No content pages yet",
      },
      { key: "thin", label: "Thin Content", value: metrics.thinContent, icon: "file", view: "content", filter: "THIN_CONTENT" },
      { key: "title", label: "Missing Title", value: metrics.missingTitle, icon: "alert", view: "content", filter: "TITLE_MISSING" },
      { key: "meta", label: "Missing Meta", value: metrics.missingMeta, icon: "alert", view: "content", filter: "META_MISSING" },
      { key: "h1", label: "Missing H1", value: metrics.missingH1, icon: "alert", view: "content", filter: "H1_MISSING" },
    ];
  }, [metrics]);

  const urlColumn = (header) => ({
    key: "url",
    header,
    render: (r) => {
      const { host, path } = splitUrl(r.url);
      return (
        <span className="content-url-cell" title={r.url}>
          <span className="content-url-path">{path}</span>
          <span className="content-url-host">{host}</span>
        </span>
      );
    },
  });

  const actionsColumn = {
    key: "actions",
    header: "Actions",
    render: (r) => (
      <RowActionsMenu
        onPreview={() => openDetail(r)}
        previewLabel="View Details"
        extraItems={[
          {
            key: "open",
            label: "Open URL",
            icon: "globe",
            onClick: () => window.open(r.url, "_blank", "noopener,noreferrer"),
          },
        ]}
      />
    ),
  };

  const issueColumns = [
    urlColumn("URL"),
    { key: "kind", header: "Type", render: (r) => <KindBadge kind={r.kind} /> },
    { key: "httpStatus", header: "HTTP Status", render: (r) => <HttpBadge row={r} /> },
    {
      key: "finalUrl",
      header: "Final URL",
      render: (r) => (r.isRedirect && r.finalUrl ? (
        <span className="content-truncate" title={r.finalUrl}>
          {r.finalUrl}{r.finalStatus != null && <span className="muted"> ({r.finalStatus})</span>}
        </span>
      ) : <span className="muted">—</span>),
    },
    {
      key: "reason",
      header: "Reason",
      render: (r) => (r.errorReason ? <span className="content-truncate" title={r.errorReason}>{r.errorReason}</span> : <span className="muted">—</span>),
    },
    {
      key: "lastCrawledAt",
      header: "Last Crawled",
      render: (r) => (
        <span>
          {formatDateTime(r.lastCrawledAt)}
          {!r.inLatestCrawl && <><br /><span className="muted" style={{ fontSize: 12 }}>Not in latest crawl</span></>}
        </span>
      ),
    },
    actionsColumn,
  ];

  const columns = [
    urlColumn("Page URL"),
    {
      key: "title",
      header: "Title",
      render: (r) => (r.title ? <span className="content-truncate" title={r.title}>{r.title}</span> : <span className="muted">—</span>),
    },
    {
      key: "h1",
      header: "H1",
      render: (r) => (r.h1 ? (
        <span className="content-truncate" title={r.h1}>
          {r.h1}{r.h1Count > 1 && <span className="muted"> (+{r.h1Count - 1})</span>}
        </span>
      ) : <span className="muted">—</span>),
    },
    { key: "wordCount", header: "Word Count", render: (r) => formatNumber(r.wordCount) },
    { key: "score", header: "SEO Score", render: (r) => <ScoreBadge score={r.score} /> },
    {
      key: "issuesCol",
      header: "Issues",
      render: (r) => (r.issueCount ? (
        <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
          <strong>{r.issueCount}</strong> <SeverityBadge severity={r.topSeverity} />
        </span>
      ) : <span className="badge content-small content-score-good">None</span>),
    },
    {
      key: "status",
      header: "Status",
      render: (r) => (
        <StatusSelect value={r.status} disabled={savingId === r.id} onChange={(s) => handleStatusChange(r, s)} />
      ),
    },
    {
      key: "lastCrawledAt",
      header: "Last Crawled",
      render: (r) => (
        <span>
          {formatDateTime(r.lastCrawledAt)}
          {!r.inLatestCrawl && <><br /><span className="muted" style={{ fontSize: 12 }}>Not in latest crawl</span></>}
        </span>
      ),
    },
    actionsColumn,
  ];

  if (loading) return <div className="empty">Loading project…</div>;
  if (error) return <div className="empty" style={{ color: "var(--danger)" }}>{error}</div>;
  if (!client) return <div className="empty">Client not found.</div>;
  if (!project) return <div className="empty">Project not found for this client.</div>;

  const hasWebsiteUrl = Boolean(project.websiteUrl);
  const hasAnyCrawl = Boolean(summary?.latestCrawl);
  const hasPages = Boolean(metrics && (metrics.contentPages > 0 || metrics.redirects > 0 || metrics.errors > 0 || metrics.pagesNotInLatestCrawl > 0));
  const isContentView = view === "content";
  const crawlIssueCount = metrics ? metrics.redirects + metrics.errors : 0;
  const filtersActive = Boolean(
    search || filters.status || filters.issue || filters.scoreBand || filters.presence
    || filters.sort !== INITIAL_FILTERS.sort || filters.kind !== INITIAL_FILTERS.kind
  );
  const crawlBusy = starting || Boolean(activeCrawl);
  const issueTypes = summary?.issueTypes || [];

  return (
    <>
      <section className="page-head">
        <div>
          <button type="button" className="link-action" onClick={() => navigate(basePath)} style={{ marginBottom: 8 }}>
            <span style={{ marginRight: 4 }}><FaArrowLeft /></span> Back to {project.name}
          </button>
          <p className="muted">
            Client: <strong>{client.name}</strong>
            {" · "}
            Project: <strong>{project.name}</strong>
          </p>
        </div>
      </section>

      <div className="content-head">
        <div>
          <h1>Content</h1>
          <p className="muted">Discover this website's pages and audit their on-page content.</p>
        </div>
        <div className="content-toolbar">
          <span className="badge type content-chip" title={project.websiteUrl || ""}>
            <Icon name="globe" /> {project.websiteUrl || "No website URL"}
          </span>
          <span className="badge type content-chip" title="Project location">
            <Icon name="target" /> {project.location || "—"}
          </span>
          <button type="button" className="btn" onClick={handleCrawl} disabled={!hasWebsiteUrl || crawlBusy || !summary}>
            <Icon name="search" /> {crawlBusy ? "Crawling…" : hasAnyCrawl ? "Re-crawl Website" : "Crawl Website"}
          </button>
          <button type="button" className="btn secondary" onClick={() => setHistoryOpen(true)}>
            <Icon name="history" /> Crawl History
          </button>
        </div>
      </div>

      {summaryError && (
        <p style={{ color: "var(--danger)", marginBottom: 12 }} role="alert">{summaryError}</p>
      )}

      <CrawlStatusCard activeCrawl={activeCrawl} latestCrawl={summary?.latestCrawl} starting={starting} metrics={metrics} />

      {!summary && !summaryError ? (
        <div className="empty">Loading content…</div>
      ) : !hasPages ? (
        <article className="panel backlinks-empty-state">
          <div className="backlinks-empty-icon"><Icon name="file" /></div>
          <h3>{crawlBusy ? "Crawl in progress…" : "No pages crawled yet"}</h3>
          <p className="muted">
            {!hasWebsiteUrl
              ? "Add a website URL to this project to crawl its pages."
              : crawlBusy
                ? "Pages will appear here once the crawl finishes."
                : "Click Crawl Website to discover and audit this project's pages."}
          </p>
        </article>
      ) : (
        <>
          <section className="dashboard-grid content-summary-grid">
            {statCards.map((s) => {
              const clickable = Boolean(s.view);
              const active = s.view === "issues"
                ? view === "issues" && filters.kind === s.kind
                : s.view === "content" && s.filter && view === "content" && filters.issue === s.filter;
              const onClick = !clickable ? undefined : s.view === "issues"
                ? () => switchView("issues", s.kind)
                : () => {
                  if (view !== "content") switchView("content");
                  updateFilter("issue", s.filter);
                };
              return (
                <div
                  className={`stat-card ${clickable ? "clickable" : ""} ${active ? "active" : ""}`}
                  key={s.key}
                  onClick={onClick}
                  role={clickable ? "button" : undefined}
                  tabIndex={clickable ? 0 : undefined}
                >
                  <div className="stat-card-top">
                    <div className="icon-label">
                      <span className="stat-icon"><Icon name={s.icon} /></span>
                      <span className="stat-label">{s.label}</span>
                    </div>
                  </div>
                  <strong className="stat-value">{typeof s.value === "number" ? s.value.toLocaleString() : s.value}</strong>
                  {s.sub && <span className="stat-sub neutral">{s.sub}</span>}
                </div>
              );
            })}
          </section>

          <p className="muted" style={{ fontSize: 12.5, marginBottom: 12 }}>
            Content metrics use only content pages (HTTP 200 HTML). Scores are an internal content health check, not a Google ranking score.
          </p>

          <div className="tabs content-view-tabs">
            <button type="button" className={isContentView ? "active" : ""} onClick={() => switchView("content")}>
              <Icon name="file" /> Content Pages ({countOrDash(metrics?.contentPages)})
            </button>
            <button type="button" className={!isContentView ? "active" : ""} onClick={() => switchView("issues")}>
              <Icon name="alert" /> Crawl Issues ({countOrDash(crawlIssueCount)})
            </button>
          </div>

          <div className="content-filters">
            <div className="content-search">
              <Icon name="search" />
              <input
                type="text"
                placeholder="Search URL or title…"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
            </div>
            {isContentView ? (
              <>
                <select className="select-inline" value={filters.status} onChange={(e) => updateFilter("status", e.target.value)} aria-label="Filter by status">
                  <option value="">All statuses</option>
                  {CONTENT_PAGE_STATUSES.map((s) => (
                    <option key={s} value={s}>{s}{summary?.statusCounts?.[s] ? ` (${summary.statusCounts[s]})` : ""}</option>
                  ))}
                </select>
                <select className="select-inline" value={filters.issue} onChange={(e) => updateFilter("issue", e.target.value)} aria-label="Filter by issue">
                  <option value="">All content pages</option>
                  <option value="any">With any issue</option>
                  <option value="none">No issues</option>
                  {issueTypes.filter((t) => issueCounts[t.code]).map((t) => (
                    <option key={t.code} value={t.code}>{t.title} ({issueCounts[t.code]})</option>
                  ))}
                </select>
                <select className="select-inline" value={filters.scoreBand} onChange={(e) => updateFilter("scoreBand", e.target.value)} aria-label="Filter by score">
                  <option value="">Any score</option>
                  <option value="good">Good (80–100)</option>
                  <option value="fair">Fair (50–79)</option>
                  <option value="poor">Poor (0–49)</option>
                </select>
              </>
            ) : (
              <select className="select-inline" value={filters.kind} onChange={(e) => updateFilter("kind", e.target.value)} aria-label="Filter by type">
                <option value="issues">Redirects &amp; errors</option>
                <option value="redirect">Redirects ({countOrDash(metrics?.redirects)})</option>
                <option value="error">Errors ({countOrDash(metrics?.errors)})</option>
              </select>
            )}
            <select className="select-inline" value={filters.presence} onChange={(e) => updateFilter("presence", e.target.value)} aria-label="Filter by crawl">
              <option value="">In latest crawl</option>
              <option value="missing">
                Not in latest crawl{isContentView ? ` (${metrics?.pagesNotInLatestCrawl || 0})` : ""}
              </option>
              <option value="all">All stored URLs</option>
            </select>
            <select className="select-inline" value={filters.sort} onChange={(e) => updateFilter("sort", e.target.value)} aria-label="Sort">
              {(isContentView ? SORT_OPTIONS : ISSUE_SORT_OPTIONS).map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
            {filtersActive && (
              <button type="button" className="link-action" onClick={() => switchView(view)}>Clear filters</button>
            )}
          </div>

          {tableError && <p style={{ color: "var(--danger)", marginBottom: 8 }} role="alert">{tableError}</p>}

          <DataTable
            key={view}
            columns={isContentView ? columns : issueColumns}
            data={rows.filter((r) => (isContentView ? r.kind === "content" : r.kind !== "content"))}
            itemLabel={isContentView ? "content pages" : "URLs"}
            hideViewToggle
            onRowClick={openDetail}
            rowClassName={(r) => (r.inLatestCrawl ? "" : "content-muted-row")}
            emptyMessage={
              tableLoading ? "Loading…"
                : filtersActive ? "Nothing matches these filters."
                  : isContentView ? "No content pages found." : "No redirects or errors found in the latest crawl."
            }
            serverPagination={{
              page,
              pageSize,
              total,
              pageSizeOptions: PAGE_SIZE_OPTIONS,
              onPageChange: setPage,
              onPageSizeChange: (n) => { setPageSize(n); setPage(1); },
            }}
          />
        </>
      )}

      {historyOpen && (
        <CrawlHistoryModal
          seoProjectId={parsedProjectId}
          clientId={parsedClientId}
          onClose={() => setHistoryOpen(false)}
        />
      )}
    </>
  );
}
