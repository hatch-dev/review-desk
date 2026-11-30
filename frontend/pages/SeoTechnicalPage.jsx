import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { useDocumentHead } from "../hooks/useDocumentHead";
import Icon from "../components/Icon";
import DataTable, { RowActionsMenu } from "../components/DataTable";
import { FaArrowLeft } from "react-icons/fa6";
import { seoClientsAPI, seoTechnicalAPI } from "../services/api";
import { errorAlert, successAlert } from "../utils/alerts";
import { formatDateTime, idFromParam } from "../utils/helpers";
import { SeverityBadge, splitUrl } from "../components/SeoContentBadges";
import {
  UrlTypeBadge, IndexabilityBadge, StatusCodeBadge, URL_TYPE_LABELS, CRAWLABILITY_LABELS, INDEXABILITY_LABELS,
} from "../components/SeoTechnicalBadges";
import "../styles/seoContent.css";
import "../styles/seoTechnical.css";

const POLL_MS = 3000;
const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];
const SEVERITIES = ["critical", "warning", "notice"];
const ISSUE_FILTERS = { severity: "", category: "", code: "" };
const URL_FILTERS = { type: "", crawlability: "", indexability: "", statusClass: "", sort: "url:asc", presence: "" };

const URL_SORTS = [
  { value: "url:asc", label: "URL (A–Z)" },
  { value: "status:asc", label: "HTTP status" },
  { value: "issues:desc", label: "Most issues" },
  { value: "inlinks:desc", label: "Most inlinks" },
  { value: "depth:desc", label: "Deepest first" },
];

function num(value) {
  return value == null ? "—" : Number(value).toLocaleString();
}

function UrlCell({ url }) {
  const { host, path } = splitUrl(url || "");
  return (
    <span className="content-url-cell" title={url}>
      <span className="content-url-path">{path}</span>
      <span className="content-url-host">{host}</span>
    </span>
  );
}

function CrawlStatusBadge({ status }) {
  const map = { running: "content-sev-notice", queued: "content-sev-notice", completed: "content-score-good", failed: "content-sev-critical" };
  const label = status ? status.charAt(0).toUpperCase() + status.slice(1) : "—";
  return <span className={`badge content-small ${map[status] || "content-score-none"}`}>{label}</span>;
}

function CrawlCard({ activeCrawl, latestCrawl, starting }) {
  if (activeCrawl) {
    const saving = activeCrawl.urlsSaved > 0;
    const target = Math.min(activeCrawl.urlsDiscovered || 0, activeCrawl.maxPages || 0);
    const pct = saving ? 100 : target ? Math.round((activeCrawl.urlsFetched / target) * 100) : 0;
    return (
      <article className="panel content-crawl-card">
        <div className="content-crawl-meta">
          <strong><span className="content-spinner" />{saving ? "Saving and analysing URLs…" : "Running technical crawl…"}</strong>
          <span className="muted">
            {saving
              ? `${num(activeCrawl.urlsSaved)} URLs saved`
              : `${num(activeCrawl.urlsFetched)} URLs fetched · ${num(activeCrawl.urlsDiscovered)} discovered (limit ${num(activeCrawl.maxPages)})`}
            {" · started "}{formatDateTime(activeCrawl.startedAt)}
          </span>
        </div>
        <div className="seo-progress-row content-crawl-progress">
          <div className="seo-progress-track large">
            <div className="seo-progress-fill" style={{ width: `${Math.min(100, pct)}%` }} />
          </div>
          <span className="seo-progress-value">{Math.min(100, pct)}%</span>
        </div>
      </article>
    );
  }
  if (starting) {
    return (
      <article className="panel content-crawl-card">
        <strong><span className="content-spinner" />Starting technical crawl…</strong>
      </article>
    );
  }
  if (!latestCrawl) return null;
  const done = latestCrawl.status === "completed";
  return (
    <article className="panel content-crawl-card">
      <div className="content-crawl-meta">
        <span>
          Last technical crawl <CrawlStatusBadge status={latestCrawl.status} />
          {" "}{formatDateTime(latestCrawl.finishedAt || latestCrawl.startedAt)}
        </span>
        {done && (
          <span className="content-crawl-counts">
            <span>URLs saved: <strong>{num(latestCrawl.urlsSaved)}</strong></span>
            <span>Crawlable pages: <strong>{num(latestCrawl.pagesCrawlable)}</strong></span>
            <span>Redirects: <strong>{num(latestCrawl.redirects)}</strong></span>
            <span>Broken: <strong>{num(latestCrawl.brokenUrls)}</strong></span>
            <span>Server errors: <strong>{num(latestCrawl.serverErrors)}</strong></span>
            <span>Failed: <strong>{num(latestCrawl.failedUrls)}</strong></span>
            <span>Blocked: <strong>{num(latestCrawl.blockedUrls)}</strong></span>
            <span>Non-HTML skipped: <strong>{num(latestCrawl.nonHtmlSkipped)}</strong></span>
          </span>
        )}
        {latestCrawl.limitReached && (
          <span className="muted">Crawl stopped at the {num(latestCrawl.maxPages)}-URL limit, so some URLs may not be included.</span>
        )}
      </div>
      {latestCrawl.status === "failed" && latestCrawl.errorMessage && (
        <p className="content-crawl-error" role="alert">{latestCrawl.errorMessage}</p>
      )}
    </article>
  );
}

function HistoryModal({ seoProjectId, clientId, onClose }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    seoTechnicalAPI.crawls(seoProjectId, clientId)
      .then((data) => { if (!cancelled) setItems((Array.isArray(data) ? data : []).filter((c) => c.seoProjectId === seoProjectId)); })
      .catch((e) => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [seoProjectId, clientId]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal content-history-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2><Icon name="history" /> Technical Crawl History</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="modal-body">
          {loading ? <p className="muted">Loading history…</p>
            : error ? <p style={{ color: "var(--danger)" }}>{error}</p>
              : !items.length ? <p className="muted">No technical crawls yet.</p>
                : (
                  <DataTable
                    columns={[
                      { key: "startedAt", header: "Started", render: (c) => formatDateTime(c.startedAt) },
                      { key: "status", header: "Status", render: (c) => <CrawlStatusBadge status={c.status} /> },
                      { key: "urls", header: "URLs", render: (c) => num(c.urlsSaved) },
                      { key: "pages", header: "Crawlable", render: (c) => num(c.pagesCrawlable) },
                      { key: "redirects", header: "Redirects", render: (c) => num(c.redirects) },
                      { key: "broken", header: "Broken", render: (c) => num(c.brokenUrls) },
                      { key: "issues", header: "Issues", render: (c) => num(c.issuesFound) },
                      { key: "note", header: "Note", render: (c) => c.errorMessage || (c.limitReached ? "URL limit reached" : "—") },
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

function BreakdownList({ title, rows, emptyText }) {
  const total = rows.reduce((a, r) => a + r.value, 0);
  return (
    <article className="panel">
      <h2>{title}</h2>
      {!total ? <p className="muted">{emptyText}</p> : (
        <ul className="tech-breakdown">
          {rows.map((r) => (
            <li key={r.key}>
              <span className="tech-breakdown-label">{r.label}</span>
              <span className="tech-breakdown-bar"><span style={{ width: `${Math.round((r.value / total) * 100)}%` }} /></span>
              <strong>{r.value.toLocaleString()}</strong>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

// Project-scoped Technical SEO page
export default function SeoTechnicalPage() {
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

  const [view, setView] = useState("issues");
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [tableLoading, setTableLoading] = useState(false);
  const [tableError, setTableError] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [issueFilters, setIssueFilters] = useState(ISSUE_FILTERS);
  const [urlFilters, setUrlFilters] = useState(URL_FILTERS);
  const reqRef = useRef(0);

  const basePath = `/seo/clients/${parsedClientId}/projects/${parsedProjectId}`;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setClient(null);
    setProject(null);
    setSummary(null);
    Promise.all([seoClientsAPI.getOne(parsedClientId), getSeoProjectForClient(parsedClientId, parsedProjectId)])
      .then(([c, p]) => { if (!cancelled) { setClient(c); setProject(p); } })
      .catch((e) => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [parsedClientId, parsedProjectId]);

  useDocumentHead(
    project ? `${project.name} — Technical SEO` : "Technical SEO",
    project && client ? `Technical SEO audit for ${project.name} (${client.name}).` : undefined
  );

  const projectReady = Boolean(project && project.id === parsedProjectId);

  const loadSummary = useCallback(async () => {
    try {
      const data = await seoTechnicalAPI.summary(parsedProjectId, parsedClientId);
      if (data?.project?.id !== parsedProjectId) return null;
      setSummary(data);
      setSummaryError("");
      return data;
    } catch (e) {
      setSummaryError(e.message);
      return null;
    }
  }, [parsedProjectId, parsedClientId]);

  const loadTable = useCallback(async () => {
    const reqId = ++reqRef.current;
    setTableLoading(true);
    setTableError("");
    try {
      const base = { seoProjectId: parsedProjectId, clientId: parsedClientId, page, pageSize, search };
      let data;
      if (view === "issues") {
        data = await seoTechnicalAPI.issues({ ...base, ...issueFilters });
      } else {
        const [sort, dir] = urlFilters.sort.split(":");
        data = await seoTechnicalAPI.urls({
          ...base,
          type: urlFilters.type,
          crawlability: urlFilters.crawlability,
          indexability: urlFilters.indexability,
          statusClass: urlFilters.statusClass,
          presence: urlFilters.presence,
          sort,
          dir,
        });
      }
      if (reqId !== reqRef.current) return;
      setRows((data?.items || []).filter((r) => r.seoProjectId === parsedProjectId));
      setTotal(data?.total || 0);
    } catch (e) {
      if (reqId === reqRef.current) setTableError(e.message);
    } finally {
      if (reqId === reqRef.current) setTableLoading(false);
    }
  }, [parsedProjectId, parsedClientId, page, pageSize, search, view, issueFilters, urlFilters]);

  useEffect(() => { if (projectReady) loadSummary(); }, [projectReady, loadSummary]);
  useEffect(() => { if (projectReady) loadTable(); }, [projectReady, loadTable]);

  useEffect(() => {
    const t = setTimeout(() => { setSearch(searchInput.trim()); setPage(1); }, 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  const activeCrawl = summary?.activeCrawl || null;

  // Poll while crawl runs
  useEffect(() => {
    if (!activeCrawl) return undefined;
    const watchId = activeCrawl.id;
    const timer = setInterval(async () => {
      const data = await loadSummary();
      if (!data || data.activeCrawl) return;
      loadTable();
      const finished = data.latestCrawl;
      if (finished && finished.id === watchId) {
        if (finished.status === "completed") successAlert("Technical crawl complete", `${finished.urlsSaved} URLs analysed.`);
        else if (finished.status === "failed") errorAlert("Technical crawl failed", finished.errorMessage || "The crawl did not finish.");
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [activeCrawl?.id, loadSummary, loadTable]);

  const handleCrawl = async () => {
    if (starting || activeCrawl) return;
    setStarting(true);
    try {
      await seoTechnicalAPI.startCrawl({ seoProjectId: parsedProjectId, clientId: parsedClientId });
    } catch (e) {
      errorAlert("Could not start technical crawl", e.message || "Please try again.");
    } finally {
      await loadSummary();
      setStarting(false);
    }
  };

  const switchView = (next, urlPreset = {}, issuePreset = {}) => {
    setView(next);
    setIssueFilters({ ...ISSUE_FILTERS, ...issuePreset });
    setUrlFilters({ ...URL_FILTERS, ...urlPreset });
    setSearchInput("");
    setSearch("");
    setPage(1);
  };

  const setIssueFilter = (key, value) => { setIssueFilters((p) => ({ ...p, [key]: value })); setPage(1); };
  const setUrlFilter = (key, value) => { setUrlFilters((p) => ({ ...p, [key]: value })); setPage(1); };
  const openUrl = (urlId) => navigate(`${basePath}/technical/${urlId}`);

  const metrics = summary?.metrics;
  const cards = useMemo(() => {
    if (!metrics) return [];
    return [
      { key: "discovered", label: "URLs Discovered", value: metrics.urlsDiscovered, icon: "globe", go: () => switchView("urls") },
      { key: "crawlable", label: "Crawlable Pages", value: metrics.crawlablePages, icon: "check", go: () => switchView("urls", { type: "page" }) },
      { key: "indexable", label: "Indexable Pages", value: metrics.indexablePages, icon: "search", go: () => switchView("urls", { type: "page", indexability: "indexable" }) },
      { key: "nonindexable", label: "Non-Indexable Pages", value: metrics.nonIndexablePages, icon: "eye", go: () => switchView("urls", { type: "page", indexability: "not_indexable" }) },
      { key: "redirects", label: "Redirects", value: metrics.redirects, icon: "link", go: () => switchView("urls", { type: "redirect" }) },
      { key: "broken", label: "Broken URLs", value: metrics.brokenUrls, icon: "alert", go: () => switchView("urls", { type: "client_error" }) },
      { key: "server", label: "Server Errors", value: metrics.serverErrors, icon: "alert", go: () => switchView("urls", { type: "server_error" }) },
      { key: "issues", label: "Technical Issues", value: metrics.technicalIssues, icon: "activity", go: () => switchView("issues") },
    ];
  }, [metrics]);

  const issueColumns = [
    {
      key: "issue",
      header: "Issue",
      render: (r) => <strong className="tech-issue-title">{r.title}</strong>,
    },
    { key: "url", header: "URL", render: (r) => <UrlCell url={r.url} /> },
    { key: "status", header: "HTTP Status", render: (r) => (r.urlType === "blocked" ? <span className="muted">Not fetched</span> : <StatusCodeBadge status={r.httpStatus} statusClass={r.httpStatus == null ? "none" : `${Math.floor(r.httpStatus / 100)}xx`} />) },
    { key: "category", header: "Category", render: (r) => <span className="badge type content-small">{r.category}</span> },
    { key: "severity", header: "Severity", render: (r) => <SeverityBadge severity={r.severity} /> },
    { key: "description", header: "Description", render: (r) => <span className="tech-cell-text" title={r.description}>{r.description}</span> },
    { key: "recommendation", header: "Recommendation", render: (r) => <span className="tech-cell-text" title={r.recommendation}>{r.recommendation}</span> },
    {
      key: "actions",
      header: "Actions",
      render: (r) => (
        <RowActionsMenu
          onPreview={() => openUrl(r.urlId)}
          previewLabel="URL Details"
          extraItems={[{ key: "open", label: "Open URL", icon: "globe", onClick: () => window.open(r.url, "_blank", "noopener,noreferrer") }]}
        />
      ),
    },
  ];

  const urlColumns = [
    { key: "url", header: "URL", render: (r) => <UrlCell url={r.url} /> },
    { key: "type", header: "Type", render: (r) => <UrlTypeBadge type={r.urlType} /> },
    { key: "status", header: "HTTP Status", render: (r) => (r.urlType === "blocked" ? <span className="muted">Not fetched</span> : <StatusCodeBadge status={r.httpStatus} statusClass={r.statusClass} />) },
    { key: "crawlability", header: "Crawlability", render: (r) => CRAWLABILITY_LABELS[r.crawlability] || r.crawlability },
    { key: "indexability", header: "Indexability", render: (r) => <IndexabilityBadge value={r.indexability} /> },
    {
      key: "final",
      header: "Final URL",
      render: (r) => (r.urlType === "redirect" && r.finalUrl ? (
        <span className="content-truncate" title={r.finalUrl}>
          {r.finalUrl}{r.redirectHops > 1 && <span className="muted"> ({r.redirectHops} hops)</span>}
        </span>
      ) : <span className="muted">—</span>),
    },
    { key: "inlinks", header: "Inlinks", render: (r) => num(r.inlinkCount) },
    {
      key: "issues",
      header: "Issues",
      render: (r) => (r.issueCount ? (
        <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
          <strong>{r.issueCount}</strong> <SeverityBadge severity={r.topSeverity} />
        </span>
      ) : <span className="badge content-small content-score-good">None</span>),
    },
    {
      key: "actions",
      header: "Actions",
      render: (r) => (
        <RowActionsMenu
          onPreview={() => openUrl(r.id)}
          previewLabel="URL Details"
          extraItems={[{ key: "open", label: "Open URL", icon: "globe", onClick: () => window.open(r.url, "_blank", "noopener,noreferrer") }]}
        />
      ),
    },
  ];

  if (loading) return <div className="empty">Loading project…</div>;
  if (error) return <div className="empty" style={{ color: "var(--danger)" }}>{error}</div>;
  if (!client) return <div className="empty">Client not found.</div>;
  if (!project) return <div className="empty">Project not found for this client.</div>;

  const hasWebsiteUrl = Boolean(project.websiteUrl);
  const crawlBusy = starting || Boolean(activeCrawl);
  const hasData = Boolean(metrics && metrics.urlsDiscovered > 0);
  const isIssues = view === "issues";
  const filtersActive = Boolean(search || (isIssues
    ? Object.values(issueFilters).some(Boolean)
    : Object.entries(urlFilters).some(([k, v]) => (k === "sort" ? v !== URL_FILTERS.sort : Boolean(v)))));
  const issueTypes = summary?.issueTypes || [];
  const issueCounts = summary?.issueCounts || {};
  const statusClasses = summary?.statusClasses || {};
  const severityCounts = summary?.severityCounts || {};
  const categoryCounts = summary?.categoryCounts || {};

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
          <h1>Technical SEO</h1>
          <p className="muted">Crawlability, indexability, status codes, redirects and URL structure from a live crawl.</p>
        </div>
        <div className="content-toolbar">
          <span className="badge type content-chip" title={project.websiteUrl || ""}>
            <Icon name="globe" /> {project.websiteUrl || "No website URL"}
          </span>
          <button type="button" className="btn" onClick={handleCrawl} disabled={!hasWebsiteUrl || crawlBusy || !summary}>
            <Icon name="search" /> {crawlBusy ? "Crawling…" : summary?.latestCrawl ? "Re-crawl Website" : "Run Technical Crawl"}
          </button>
          <button type="button" className="btn secondary" onClick={() => setHistoryOpen(true)}>
            <Icon name="history" /> Crawl History
          </button>
        </div>
      </div>

      {summaryError && <p style={{ color: "var(--danger)", marginBottom: 12 }} role="alert">{summaryError}</p>}

      <CrawlCard activeCrawl={activeCrawl} latestCrawl={summary?.latestCrawl} starting={starting} />

      {!summary && !summaryError ? (
        <div className="empty">Loading technical data…</div>
      ) : !hasData ? (
        <article className="panel backlinks-empty-state">
          <div className="backlinks-empty-icon"><Icon name="activity" /></div>
          <h3>{crawlBusy ? "Technical crawl in progress…" : "No technical crawl yet"}</h3>
          <p className="muted">
            {!hasWebsiteUrl
              ? "Add a website URL to this project to run a technical crawl."
              : crawlBusy ? "Results will appear here once the crawl finishes."
                : "Click Run Technical Crawl to check this project's URLs."}
          </p>
        </article>
      ) : (
        <>
          <section className="dashboard-grid content-summary-grid">
            {cards.map((c) => (
              <div className="stat-card clickable" key={c.key} onClick={c.go} role="button" tabIndex={0}>
                <div className="stat-card-top">
                  <div className="icon-label">
                    <span className="stat-icon"><Icon name={c.icon} /></span>
                    <span className="stat-label">{c.label}</span>
                  </div>
                </div>
                <strong className="stat-value">{num(c.value)}</strong>
              </div>
            ))}
          </section>

          <p className="muted" style={{ fontSize: 12.5, marginBottom: 12 }}>
            Indexability is based on this crawl's HTML, headers and canonicals only. It does not show whether Google has indexed a page.
            {(metrics.failedUrls > 0 || metrics.blockedUrls > 0) && (
              <> Also found: {num(metrics.failedUrls)} failed and {num(metrics.blockedUrls)} robots.txt-blocked URLs.</>
            )}
          </p>

          <section className="tech-breakdown-grid">
            <BreakdownList
              title="Status Codes"
              emptyText="No status data."
              rows={[
                { key: "2xx", label: "2xx Success", value: statusClasses["2xx"] || 0 },
                { key: "3xx", label: "3xx Redirect", value: statusClasses["3xx"] || 0 },
                { key: "4xx", label: "4xx Client error", value: statusClasses["4xx"] || 0 },
                { key: "5xx", label: "5xx Server error", value: statusClasses["5xx"] || 0 },
                { key: "none", label: "No response / not fetched", value: statusClasses.none || 0 },
              ]}
            />
            <BreakdownList
              title="Issues by Severity"
              emptyText="No technical issues detected."
              rows={SEVERITIES.map((s) => ({ key: s, label: s.charAt(0).toUpperCase() + s.slice(1), value: severityCounts[s] || 0 }))}
            />
            <BreakdownList
              title="Issues by Category"
              emptyText="No technical issues detected."
              rows={(summary.categories || []).map((c) => ({ key: c, label: c, value: categoryCounts[c] || 0 }))}
            />
            <article className="panel">
              <h2>URL Structure</h2>
              <dl className="content-kv">
                <dt>Max click depth</dt><dd>{num(summary.structure?.maxClickDepth)}</dd>
                <dt>Max folder depth</dt><dd>{num(summary.structure?.maxPathDepth)}</dd>
                <dt>URLs with link variants</dt><dd>{num(summary.structure?.urlsWithVariants)}</dd>
                <dt>URLs linked with #fragments</dt><dd>{num(summary.structure?.urlsLinkedWithFragments)}</dd>
              </dl>
              <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
                Fragment links are normal and are not reported as issues.
              </p>
            </article>
          </section>

          <div className="tabs content-view-tabs">
            <button type="button" className={isIssues ? "active" : ""} onClick={() => switchView("issues")}>
              <Icon name="alert" /> Technical Issues ({num(metrics.technicalIssues)})
            </button>
            <button type="button" className={!isIssues ? "active" : ""} onClick={() => switchView("urls")}>
              <Icon name="globe" /> URLs ({num(metrics.urlsDiscovered)})
            </button>
          </div>

          <div className="content-filters">
            <div className="content-search">
              <Icon name="search" />
              <input
                type="text"
                placeholder={isIssues ? "Search URL or issue…" : "Search URL…"}
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
            </div>
            {isIssues ? (
              <>
                <select className="select-inline" value={issueFilters.severity} onChange={(e) => setIssueFilter("severity", e.target.value)} aria-label="Severity">
                  <option value="">All severities</option>
                  {SEVERITIES.map((s) => <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)} ({severityCounts[s] || 0})</option>)}
                </select>
                <select className="select-inline" value={issueFilters.category} onChange={(e) => setIssueFilter("category", e.target.value)} aria-label="Category">
                  <option value="">All categories</option>
                  {(summary.categories || []).map((c) => <option key={c} value={c}>{c} ({categoryCounts[c] || 0})</option>)}
                </select>
                <select className="select-inline" value={issueFilters.code} onChange={(e) => setIssueFilter("code", e.target.value)} aria-label="Issue type">
                  <option value="">All issue types</option>
                  {issueTypes.filter((t) => issueCounts[t.code]).map((t) => (
                    <option key={t.code} value={t.code}>{t.title} ({issueCounts[t.code]})</option>
                  ))}
                </select>
              </>
            ) : (
              <>
                <select className="select-inline" value={urlFilters.type} onChange={(e) => setUrlFilter("type", e.target.value)} aria-label="URL type">
                  <option value="">All URL types</option>
                  {Object.entries(URL_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <select className="select-inline" value={urlFilters.statusClass} onChange={(e) => setUrlFilter("statusClass", e.target.value)} aria-label="Status code">
                  <option value="">All status codes</option>
                  {["2xx", "3xx", "4xx", "5xx"].map((k) => <option key={k} value={k}>{k} ({statusClasses[k] || 0})</option>)}
                  <option value="none">No response ({statusClasses.none || 0})</option>
                </select>
                <select className="select-inline" value={urlFilters.crawlability} onChange={(e) => setUrlFilter("crawlability", e.target.value)} aria-label="Crawlability">
                  <option value="">Any crawlability</option>
                  {Object.entries(CRAWLABILITY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <select className="select-inline" value={urlFilters.indexability} onChange={(e) => setUrlFilter("indexability", e.target.value)} aria-label="Indexability">
                  <option value="">Any indexability</option>
                  {Object.entries(INDEXABILITY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <select className="select-inline" value={urlFilters.presence} onChange={(e) => setUrlFilter("presence", e.target.value)} aria-label="Crawl">
                  <option value="">In latest crawl</option>
                  <option value="missing">Not in latest crawl</option>
                  <option value="all">All stored URLs</option>
                </select>
                <select className="select-inline" value={urlFilters.sort} onChange={(e) => setUrlFilter("sort", e.target.value)} aria-label="Sort">
                  {URL_SORTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </>
            )}
            {filtersActive && (
              <button type="button" className="link-action" onClick={() => switchView(view)}>Clear filters</button>
            )}
          </div>

          {tableError && <p style={{ color: "var(--danger)", marginBottom: 8 }} role="alert">{tableError}</p>}

          <DataTable
            key={view}
            keyField="id"
            columns={isIssues ? issueColumns : urlColumns}
            data={rows.filter((r) => (isIssues ? "code" in r : "urlType" in r && !("code" in r)))}
            itemLabel={isIssues ? "issues" : "URLs"}
            hideViewToggle
            onRowClick={(r) => openUrl(isIssues ? r.urlId : r.id)}
            rowClassName={(r) => (isIssues || r.inLatestCrawl ? "" : "content-muted-row")}
            emptyMessage={tableLoading ? "Loading…" : filtersActive ? "Nothing matches these filters." : isIssues ? "No technical issues detected." : "No URLs found."}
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
        <HistoryModal seoProjectId={parsedProjectId} clientId={parsedClientId} onClose={() => setHistoryOpen(false)} />
      )}
    </>
  );
}
