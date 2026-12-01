// SEO Analytics — restored from the live build (Oct 27).
// Route: /seo/clients/:clientId/projects/:projectId/analytics
// Summarises data already stored for the project (keyword checks, backlink
// snapshots, content + technical crawls). Backend: lib/seoAnalyticsRoutes.js.
import { Fragment, useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { FaArrowLeft } from "react-icons/fa6";
import { useApp } from "../context/AppContext";
import { useDocumentHead } from "../hooks/useDocumentHead";
import Icon from "../components/Icon";
import DataTable from "../components/DataTable";
import { seoClientsAPI, seoKeywordsAPI, seoTechnicalAPI } from "../services/api";
import { seoAnalyticsAPI } from "../api/seoAnalyticsApi";
import { formatDateTime, idFromParam } from "../utils/helpers";
import "../styles/seoContent.css";
import "../styles/seoTechnical.css";
import "../styles/seoAnalytics.css";

const formatNumber = (value) => (value == null ? "—" : Number(value).toLocaleString());

// ── Crawl status (content / technical) ──────────────────────────────────────
const CRAWL_STATUS = {
  queued: { label: "Queued", className: "content-sev-notice" },
  running: { label: "Running", className: "content-sev-notice" },
  completed: { label: "Completed", className: "content-score-good" },
  failed: { label: "Failed", className: "content-sev-critical" },
  interrupted: { label: "Interrupted", className: "content-sev-critical" },
};

function CrawlStatusBadge({ crawl }) {
  if (!crawl) return <span className="badge content-small content-score-none">Never run</span>;
  const info = CRAWL_STATUS[crawl.status] || { label: crawl.status, className: "content-score-none" };
  return <span className={`badge content-small ${info.className}`}>{info.label}</span>;
}

function LatestCrawlLine({ crawl, lastCompletedAt }) {
  return (
    <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
      Latest crawl: <CrawlStatusBadge crawl={crawl} />
      {crawl && <> {formatDateTime(crawl.finishedAt || crawl.startedAt)}</>}
      {crawl?.status !== "completed" && lastCompletedAt && <> · Last completed {formatDateTime(lastCompletedAt)}</>}
      {crawl?.limitReached && crawl.status === "completed" && <> · URL limit reached</>}
      {crawl?.errorMessage && (crawl.status === "failed" || crawl.status === "interrupted") && (
        <span className="content-crawl-error" style={{ display: "block", marginTop: 4 }}>{crawl.errorMessage}</span>
      )}
    </p>
  );
}

// Severity badge exactly as on the live Analytics page (warning → "fair" colour).
function SeverityBadge({ severity }) {
  const className =
    severity === "critical" ? "content-sev-critical" : severity === "warning" ? "content-score-fair" : "content-sev-notice";
  return (
    <span className={`badge content-small ${className}`}>
      {severity ? severity.charAt(0).toUpperCase() + severity.slice(1) : "—"}
    </span>
  );
}

function StatCardTop({ icon, label }) {
  return (
    <div className="stat-card-top">
      <div className="icon-label">
        <span className="stat-icon"><Icon name={icon} /></span>
        <span className="stat-label">{label}</span>
      </div>
    </div>
  );
}

// ── Keyword performance (computed from the keyword check history) ───────────
const TOP_N = 10;
const validRank = (rank) => (Number.isInteger(rank) && rank > 0 ? rank : null);
const byCreated = (a, b) => new Date(a.createdAt) - new Date(b.createdAt) || a.id - b.id;
const rankBand = (rank) =>
  rank == null ? "not_listed" : rank <= 3 ? "top3" : rank <= 10 ? "top10" : rank <= 20 ? "top20" : "beyond20";

function rankChange(current, previous, hasPrevious) {
  if (!hasPrevious) return "new";
  if (current == null && previous == null) return "unchanged";
  if (current == null) return "declined";
  if (previous == null || current < previous) return "improved";
  if (current > previous) return "declined";
  return "unchanged";
}

function buildKeywordPerformance(records) {
  const groups = new Map();
  for (const record of records || []) {
    const key = String(record.keyword || "").trim().toLowerCase();
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  }

  const keywords = [];
  for (const group of groups.values()) {
    const checks = [...group].sort(byCreated);
    const latest = checks[checks.length - 1];
    const hasPrevious = checks.length >= 2;
    const previous = hasPrevious ? checks[checks.length - 2] : null;
    const currentRank = validRank(latest.rank);
    const previousRank = previous ? validRank(previous.rank) : null;
    const change = rankChange(currentRank, previousRank, hasPrevious);
    const positionChange = change !== "new" && currentRank != null && previousRank != null ? previousRank - currentRank : null;
    const reasons = [];
    if (currentRank != null && currentRank > TOP_N) reasons.push("beyond_top_10");
    if (positionChange != null && positionChange <= -5) reasons.push("dropped_positions");
    if (change === "declined" && currentRank == null) reasons.push("dropped_out");
    keywords.push({
      keyword: String(latest.keyword).trim(),
      currentRank,
      previousRank,
      hasPrevious,
      change,
      positionChange,
      band: rankBand(currentRank),
      needsAttention: reasons.length > 0,
      attentionReasons: reasons,
      checks: checks.length,
      url: latest.url || null,
      lastCheckedAt: latest.createdAt,
      previousCheckedAt: previous ? previous.createdAt : null,
    });
  }

  keywords.sort((a, b) => {
    if (a.currentRank == null && b.currentRank == null) return a.keyword.localeCompare(b.keyword);
    if (a.currentRank == null) return 1;
    if (b.currentRank == null) return -1;
    return a.currentRank - b.currentRank || a.keyword.localeCompare(b.keyword);
  });

  if (!keywords.length) return { available: false, summary: null, keywords: [] };

  const lastCheckedAt = keywords.reduce(
    (latest, k) => (new Date(k.lastCheckedAt) > new Date(latest) ? k.lastCheckedAt : latest),
    keywords[0].lastCheckedAt
  );
  const count = (predicate) => keywords.filter(predicate).length;
  return {
    available: true,
    summary: {
      trackedKeywords: keywords.length,
      latestRecords: keywords.length,
      totalChecks: (records || []).length,
      rankedKeywords: count((k) => k.currentRank != null),
      improving: count((k) => k.change === "improved"),
      declining: count((k) => k.change === "declined"),
      unchanged: count((k) => k.change === "unchanged"),
      noPreviousCheck: count((k) => k.change === "new"),
      notListed: count((k) => k.currentRank == null),
      needsAttention: count((k) => k.needsAttention),
      lastCheckedAt,
    },
    keywords,
  };
}

function filterKeywords(keywords, filter) {
  if (filter === "improving") return keywords.filter((k) => k.change === "improved");
  if (filter === "declining") return keywords.filter((k) => k.change === "declined");
  if (filter === "not_listed") return keywords.filter((k) => k.currentRank == null);
  if (filter === "attention") return keywords.filter((k) => k.needsAttention);
  return keywords;
}

const KEYWORD_FILTERS = [
  { value: "all", label: "All keywords" },
  { value: "improving", label: "Improving" },
  { value: "declining", label: "Declining" },
  { value: "not_listed", label: "N/L (not listed)" },
  { value: "attention", label: "Needs attention" },
];
const BAND_LABELS = { top3: "Top 3", top10: "4–10", top20: "11–20", beyond20: "21+", not_listed: "N/L" };
const ATTENTION_LABELS = {
  beyond_top_10: "Beyond top 10",
  dropped_positions: "Dropped 5+ positions",
  dropped_out: "Dropped out of results",
};

function RankCell({ rank }) {
  return rank != null ? <strong>{rank}</strong> : <span className="muted">N/L</span>;
}

function ChangeCell({ row }) {
  if (row.change === "new") return <span className="muted" title="Only one check recorded">No previous check</span>;
  if (row.change === "unchanged") return <span className="muted">No change</span>;
  const improved = row.change === "improved";
  let detail;
  if (row.positionChange != null) {
    const n = Math.abs(row.positionChange);
    detail = ` ${n} ${n === 1 ? "position" : "positions"}`;
  } else {
    detail = improved ? " Now ranking" : " Dropped out";
  }
  return (
    <span className={`badge content-small ${improved ? "content-score-good" : "content-sev-critical"}`}>
      {improved ? "Improved" : "Declined"}
      {detail}
    </span>
  );
}

function KeywordPerformancePanel({ clientId, projectId, refreshKey, onOpen }) {
  const [filter, setFilter] = useState("all");
  const [records, setRecords] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    seoKeywordsAPI
      .list(projectId)
      .then((data) => {
        if (cancelled) return;
        setRecords(Array.isArray(data) ? data : []);
        setError("");
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Could not load keyword performance.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, clientId, refreshKey]);

  const performance = records ? buildKeywordPerformance(records) : null;
  const visible = performance?.available ? filterKeywords(performance.keywords, filter) : [];
  const view = records
    ? { available: performance.available, filter, summary: performance.summary, total: visible.length, keywords: visible }
    : null;
  const summary = view?.summary;

  const cards = summary
    ? [
        { key: "tracked", label: "Tracked Keywords", icon: "target", value: summary.trackedKeywords, hint: "Unique keywords", filter: "all" },
        { key: "latest", label: "Latest Ranking Records", icon: "history", value: summary.latestRecords, hint: `${formatNumber(summary.totalChecks)} checks in history`, filter: "all" },
        { key: "improving", label: "Improving", icon: "chart", value: summary.improving, hint: "Better than previous check", filter: "improving" },
        { key: "declining", label: "Declining", icon: "alert", value: summary.declining, hint: "Worse than previous check", filter: "declining" },
        { key: "nl", label: "N/L Keywords", icon: "search", value: summary.notListed, hint: "Not listed in latest check", filter: "not_listed" },
        { key: "attention", label: "Needs Attention", icon: "activity", value: summary.needsAttention, hint: "Beyond top 10 or dropped", filter: "attention" },
      ]
    : [];

  const columns = [
    { key: "keyword", header: "Keyword", render: (row) => row.keyword },
    { key: "current", header: "Current Rank", render: (row) => <RankCell rank={row.currentRank} /> },
    {
      key: "previous",
      header: "Previous Rank",
      render: (row) => (row.hasPrevious ? <RankCell rank={row.previousRank} /> : <span className="muted">—</span>),
    },
    { key: "change", header: "Change", render: (row) => <ChangeCell row={row} /> },
    { key: "band", header: "Position", render: (row) => BAND_LABELS[row.band] || "—" },
    {
      key: "attention",
      header: "Attention",
      render: (row) =>
        row.needsAttention ? (
          <span className="badge content-small content-score-fair">
            {row.attentionReasons.map((r) => ATTENTION_LABELS[r] || r).join(", ")}
          </span>
        ) : (
          <span className="muted">—</span>
        ),
    },
    { key: "checked", header: "Last Checked", render: (row) => formatDateTime(row.lastCheckedAt) },
  ];

  return (
    <article className="panel" style={{ marginTop: 18 }}>
      <div className="tech-audit-head">
        <h2><Icon name="target" /> Keyword Performance</h2>
        <button type="button" className="link-action" onClick={onOpen}>Open Keywords</button>
      </div>
      {error && <p style={{ color: "var(--danger)", marginBottom: 12 }} role="alert">{error}</p>}
      {!view && !error ? (
        <div className="empty">Loading keyword performance…</div>
      ) : view && !view.available ? (
        <p className="muted">No keyword ranking history yet. Run a keyword search in Keywords to start tracking rankings.</p>
      ) : view ? (
        <>
          <section className="dashboard-grid content-summary-grid">
            {cards.map((card) => (
              <div
                key={card.key}
                className={`stat-card clickable${view.filter === card.filter && card.filter !== "all" ? " active" : ""}`}
                onClick={() => setFilter(card.filter)}
                onKeyDown={(e) => { if (e.key === "Enter") setFilter(card.filter); }}
                role="button"
                tabIndex={0}
              >
                <StatCardTop icon={card.icon} label={card.label} />
                <strong className="stat-value">{formatNumber(card.value)}</strong>
                <span className="muted" style={{ fontSize: 12 }}>{card.hint}</span>
              </div>
            ))}
          </section>
          <div className="content-filters">
            <select className="select-inline" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Keyword filter">
              {KEYWORD_FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
            </select>
            <span className="muted" style={{ fontSize: 12.5 }}>
              {loading ? "Updating…" : `${formatNumber(view.total)} of ${formatNumber(summary.trackedKeywords)} keywords`}
            </span>
          </div>
          <DataTable
            columns={columns}
            data={view.keywords}
            keyField="keyword"
            pageSize={10}
            hideViewToggle
            view="list"
            itemLabel="keywords"
            emptyMessage="No keywords match this filter."
          />
          <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
            Each keyword compares its latest check with the check before it. Keywords with one check show no change.{" "}
            Needs attention: ranking beyond position 10, dropped 5+ positions, or dropped out of results.
            {summary.lastCheckedAt && <> Last checked {formatDateTime(summary.lastCheckedAt)}.</>}
          </p>
        </>
      ) : null}
    </article>
  );
}

// ── Technical SEO performance (computed from the technical summary) ─────────
const SEVERITY_ORDER = { critical: 0, warning: 1, notice: 2 };
const ACTIVE_CRAWL = new Set(["queued", "running"]);
const withActive = (crawl) => (crawl ? { ...crawl, active: ACTIVE_CRAWL.has(crawl.status) } : null);

function buildTechnicalPerformance(summary, category) {
  if (!summary) return { available: false };
  const available = !!summary.lastCompletedCrawl || (summary.metrics?.urlsDiscovered ?? 0) > 0;
  const base = {
    available,
    category: category || null,
    knownCategories: summary.categories || [],
    latestCrawl: withActive(summary.latestCrawl),
    lastCompletedAt: summary.lastCompletedCrawl?.finishedAt || null,
  };
  if (!available) return base;

  const counts = summary.issueCounts || {};
  const types = (summary.issueTypes || []).map((t) => ({ ...t, count: counts[t.code] || 0 })).filter((t) => t.count > 0);
  const issues = { total: 0, critical: 0, warning: 0, notice: 0 };
  const byCategory = new Map();
  for (const t of types) {
    issues.total += t.count;
    if (issues[t.severity] !== undefined) issues[t.severity] += t.count;
    if (!byCategory.has(t.category)) byCategory.set(t.category, { category: t.category, total: 0, critical: 0, warning: 0, notice: 0 });
    const entry = byCategory.get(t.category);
    entry.total += t.count;
    if (entry[t.severity] !== undefined) entry[t.severity] += t.count;
  }
  const categoryBreakdown = [...byCategory.values()].sort((a, b) => b.total - a.total || a.category.localeCompare(b.category));
  const issueTypes = (category ? types.filter((t) => t.category === category) : types).sort(
    (a, b) =>
      (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3) || b.count - a.count || a.code.localeCompare(b.code)
  );
  const selection = { category: category || null, total: 0, critical: 0, warning: 0, notice: 0 };
  for (const t of issueTypes) {
    selection.total += t.count;
    if (selection[t.severity] !== undefined) selection[t.severity] += t.count;
  }
  const m = summary.metrics;
  return {
    ...base,
    metrics: {
      urlsDiscovered: m.urlsDiscovered,
      crawlablePages: m.crawlablePages,
      indexablePages: m.indexablePages,
      nonIndexablePages: m.nonIndexablePages,
      unknownIndexability: m.unknownIndexability,
      redirects: m.redirects,
      brokenUrls: m.brokenUrls,
      serverErrors: m.serverErrors,
      failedUrls: m.failedUrls,
      blockedUrls: m.blockedUrls,
    },
    issues,
    categoryBreakdown,
    selection,
    issueTypes,
  };
}

function TechnicalPerformancePanel({ clientId, projectId, refreshKey, onOpen }) {
  const [category, setCategory] = useState("");
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    seoTechnicalAPI
      .summary(projectId, clientId)
      .then((data) => {
        if (cancelled) return;
        // Ignore a late response for a different project/client.
        if (data?.project?.id !== projectId || data?.project?.clientId !== clientId) return;
        setSummary(data);
        setError("");
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Could not load technical performance.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, clientId, refreshKey]);

  const perf = summary ? buildTechnicalPerformance(summary, category) : null;
  const metrics = perf?.metrics;
  const cards = metrics
    ? [
        { key: "total", label: "Total Technical Issues", icon: "alert", value: perf.issues.total },
        { key: "critical", label: "Critical Issues", icon: "alert", value: perf.issues.critical },
        { key: "warning", label: "Warnings", icon: "activity", value: perf.issues.warning },
        { key: "notice", label: "Notices", icon: "file", value: perf.issues.notice },
        { key: "crawlable", label: "Crawlable Pages", icon: "globe", value: metrics.crawlablePages, hint: `${formatNumber(metrics.urlsDiscovered)} URLs discovered` },
        { key: "indexable", label: "Indexable Pages", icon: "check", value: metrics.indexablePages, hint: metrics.unknownIndexability ? `${formatNumber(metrics.unknownIndexability)} unknown` : null },
        { key: "nonindexable", label: "Non-indexable Pages", icon: "lock", value: metrics.nonIndexablePages },
        { key: "redirects", label: "Redirects", icon: "link", value: metrics.redirects },
        { key: "broken", label: "Broken URLs (4xx)", icon: "alert", value: metrics.brokenUrls, hint: metrics.serverErrors ? `${formatNumber(metrics.serverErrors)} server errors (5xx)` : null },
      ]
    : [];

  const columns = [
    { key: "title", header: "Issue", render: (row) => row.title },
    { key: "category", header: "Category", render: (row) => row.category },
    { key: "severity", header: "Severity", render: (row) => <SeverityBadge severity={row.severity} /> },
    { key: "count", header: "Occurrences", render: (row) => formatNumber(row.count) },
  ];

  const latestCrawl = perf?.latestCrawl;
  const emptyText = latestCrawl?.active
    ? "Technical crawl in progress…"
    : "No completed technical crawl yet. Run a crawl in Technical SEO to see performance here.";

  return (
    <article className="panel" style={{ marginTop: 18 }}>
      <div className="tech-audit-head">
        <h2><Icon name="activity" /> Technical SEO Performance</h2>
        <button type="button" className="link-action" onClick={onOpen}>Open Technical SEO</button>
      </div>
      {error && <p style={{ color: "var(--danger)", marginBottom: 12 }} role="alert">{error}</p>}
      {!perf && !error ? (
        <div className="empty">Loading technical performance…</div>
      ) : perf && !perf.available ? (
        <>
          <p className="muted">{emptyText}</p>
          <LatestCrawlLine crawl={perf.latestCrawl} lastCompletedAt={perf.lastCompletedAt} />
        </>
      ) : perf ? (
        <>
          <section className="dashboard-grid content-summary-grid">
            {cards.map((card) => (
              <div key={card.key} className="stat-card">
                <StatCardTop icon={card.icon} label={card.label} />
                <strong className="stat-value">{formatNumber(card.value)}</strong>
                {card.hint && <span className="muted" style={{ fontSize: 12 }}>{card.hint}</span>}
              </div>
            ))}
          </section>
          <div className="content-filters">
            <select className="select-inline" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Issue category">
              <option value="">All categories ({formatNumber(perf.issues.total)})</option>
              {perf.categoryBreakdown.map((c) => (
                <option key={c.category} value={c.category}>{c.category} ({formatNumber(c.total)})</option>
              ))}
              {category && !perf.categoryBreakdown.some((c) => c.category === category) && (
                <option value={category}>{category} (0)</option>
              )}
            </select>
            <span className="muted" style={{ fontSize: 12.5 }}>
              {loading ? (
                "Updating…"
              ) : (
                <>
                  {perf.category ? perf.category : "All categories"}: {formatNumber(perf.selection.total)} issues
                  {" · "}
                  {formatNumber(perf.selection.critical)} critical · {formatNumber(perf.selection.warning)} warnings ·{" "}
                  {formatNumber(perf.selection.notice)} notices
                </>
              )}
            </span>
          </div>
          <DataTable
            columns={columns}
            data={perf.issueTypes}
            keyField="code"
            pageSize={8}
            hideViewToggle
            view="list"
            itemLabel="issue types"
            emptyMessage={perf.category ? "No issues recorded in this category." : "No technical issues recorded for this project."}
          />
          <LatestCrawlLine crawl={perf.latestCrawl} lastCompletedAt={perf.lastCompletedAt} />
        </>
      ) : null}
    </article>
  );
}

// ── Overview breakdown panel ────────────────────────────────────────────────
function BreakdownPanel({ title, icon, available, emptyText, onOpen, openLabel, children, footer }) {
  return (
    <article className="panel">
      <div className="tech-audit-head">
        <h2><Icon name={icon} /> {title}</h2>
        <button type="button" className="link-action" onClick={onOpen}>{openLabel}</button>
      </div>
      {available ? children : <p className="muted">{emptyText}</p>}
      {footer}
    </article>
  );
}

function KeyValues({ rows }) {
  return (
    <dl className="content-kv">
      {rows.map(([label, value]) => (
        <Fragment key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

// ── Page ────────────────────────────────────────────────────────────────────
export default function SeoAnalyticsPage() {
  const { clientId, projectId } = useParams();
  const parsedClientId = idFromParam(clientId);
  const parsedProjectId = idFromParam(projectId);
  const navigate = useNavigate();
  const { getSeoProjectForClient } = useApp();

  const [client, setClient] = useState(null);
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [overview, setOverview] = useState(null);
  const [overviewError, setOverviewError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const basePath = `/seo/clients/${parsedClientId}/projects/${parsedProjectId}`;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError("");
    setClient(null);
    setProject(null);
    setOverview(null);
    Promise.all([seoClientsAPI.getOne(parsedClientId), getSeoProjectForClient(parsedClientId, parsedProjectId)])
      .then(([c, p]) => {
        if (cancelled) return;
        setClient(c);
        setProject(p);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parsedClientId, parsedProjectId]);

  useDocumentHead(
    project ? `${project.name} — Analytics` : "SEO Analytics",
    project && client ? `SEO analytics overview for ${project.name} (${client.name}).` : undefined
  );

  const projectReady = !!(project && project.id === parsedProjectId);

  const loadOverview = useCallback(async () => {
    try {
      const data = await seoAnalyticsAPI.overview(parsedProjectId, parsedClientId);
      // Ignore a late response for a different project/client.
      if (data?.project?.id !== parsedProjectId || data?.project?.clientId !== parsedClientId) return;
      setOverview(data);
      setOverviewError("");
    } catch (err) {
      setOverviewError(err.message || "Could not load analytics.");
    }
  }, [parsedProjectId, parsedClientId]);

  useEffect(() => {
    if (projectReady) loadOverview();
  }, [projectReady, loadOverview]);

  const handleRefresh = async () => {
    setRefreshing(true);
    setRefreshKey((k) => k + 1);
    await loadOverview();
    setRefreshing(false);
  };

  if (loading) return <div className="empty">Loading project…</div>;
  if (loadError) return <div className="empty" style={{ color: "var(--danger)" }}>{loadError}</div>;
  if (!client) return <div className="empty">Client not found.</div>;
  if (!project) return <div className="empty">Project not found for this client.</div>;

  const keywords = overview?.keywords || { available: false };
  const backlinks = overview?.backlinks || { available: false };
  const content = overview?.content || { available: false };
  const technical = overview?.technical || { available: false };
  const hasAnyData = keywords.available || backlinks.available || content.available || technical.available;
  const hasCrawl = !!(content.latestCrawl || technical.latestCrawl);

  const summaryCards = [
    { key: "keywords", label: "Tracked Keywords", icon: "target", available: keywords.available, value: keywords.trackedKeywords, go: `${basePath}/keywords` },
    {
      key: "backlinks", label: "Backlinks", icon: "link", available: backlinks.available, value: backlinks.totalBacklinks,
      hint: backlinks.available && backlinks.totalBacklinks == null ? "Not reported" : null, go: `${basePath}/backlinks`,
    },
    {
      key: "domains", label: "Referring Domains", icon: "globe", available: backlinks.available, value: backlinks.referringDomains,
      hint: backlinks.available && backlinks.referringDomains == null ? "Not reported" : null, go: `${basePath}/backlinks`,
    },
    { key: "content", label: "Content Pages", icon: "file", available: content.available, value: content.contentPages, go: `${basePath}/content` },
    { key: "technical", label: "Technical Issues", icon: "alert", available: technical.available, value: technical.issues?.total, go: `${basePath}/technical` },
  ];

  return (
    <div className="seo-analytics-page">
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
          <h1>Analytics</h1>
          <p className="muted">
            Project overview from keyword checks, backlink snapshots and site crawls already collected in ReviewDesk.
          </p>
        </div>
        <div className="content-toolbar">
          <span className="badge type content-chip" title={project.websiteUrl || ""}>
            <Icon name="globe" /> {project.websiteUrl || "No website URL"}
          </span>
          <button type="button" className="btn secondary" onClick={handleRefresh} disabled={refreshing || !overview}>
            <Icon name="history" /> {refreshing ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      {overviewError && <p style={{ color: "var(--danger)", marginBottom: 12 }} role="alert">{overviewError}</p>}

      {!overview && !overviewError ? (
        <div className="empty">Loading analytics…</div>
      ) : overview ? (
        !hasAnyData && !hasCrawl ? (
          <article className="panel backlinks-empty-state">
            <div className="backlinks-empty-icon"><Icon name="chart" /></div>
            <h3>No analytics data yet</h3>
            <p className="muted">
              Track keywords, fetch backlinks, or run a Content or Technical SEO crawl for this project. Analytics will
              summarise that data here.
            </p>
          </article>
        ) : (
          <>
            <section className="dashboard-grid content-summary-grid">
              {summaryCards.map((card) => (
                <div
                  key={card.key}
                  className="stat-card clickable"
                  onClick={() => navigate(card.go)}
                  onKeyDown={(e) => { if (e.key === "Enter") navigate(card.go); }}
                  role="button"
                  tabIndex={0}
                >
                  <StatCardTop icon={card.icon} label={card.label} />
                  {card.available ? (
                    <strong className="stat-value">{formatNumber(card.value)}</strong>
                  ) : (
                    <strong className="stat-value muted" title="No data collected yet">—</strong>
                  )}
                  {!card.available && <span className="muted" style={{ fontSize: 12 }}>No data yet</span>}
                  {card.hint && <span className="muted" style={{ fontSize: 12 }}>{card.hint}</span>}
                </div>
              ))}
            </section>
            <p className="muted" style={{ fontSize: 12.5, marginBottom: 12 }}>
              Figures come only from data stored for this project. “—” means the data has not been collected yet.
            </p>

            <section className="tech-breakdown-grid">
              <BreakdownPanel
                title="Keywords"
                icon="target"
                available={keywords.available}
                emptyText="No keywords tracked yet."
                onOpen={() => navigate(`${basePath}/keywords`)}
                openLabel="Open Keywords"
              >
                <KeyValues
                  rows={[
                    ["Tracked keywords", formatNumber(keywords.trackedKeywords)],
                    ["Ranking (latest check)", formatNumber(keywords.rankedKeywords)],
                    ["Not ranking", formatNumber(keywords.notRanked)],
                    ["Top 3", formatNumber(keywords.top3)],
                    ["Top 10", formatNumber(keywords.top10)],
                    ["Average position", keywords.averagePosition != null ? keywords.averagePosition : "—"],
                    ["Last checked", keywords.lastCheckedAt ? formatDateTime(keywords.lastCheckedAt) : "—"],
                  ]}
                />
              </BreakdownPanel>

              <BreakdownPanel
                title="Backlinks"
                icon="link"
                available={backlinks.available}
                emptyText="No backlink snapshot fetched yet."
                onOpen={() => navigate(`${basePath}/backlinks`)}
                openLabel="Open Backlinks"
              >
                <KeyValues
                  rows={[
                    ["Total backlinks", backlinks.totalBacklinks != null ? formatNumber(backlinks.totalBacklinks) : "Not reported"],
                    ["Referring domains", backlinks.referringDomains != null ? formatNumber(backlinks.referringDomains) : "Not reported"],
                    ["Domains listed", formatNumber(backlinks.listedDomains)],
                    ["Authority score", backlinks.authorityScore != null ? backlinks.authorityScore : "Not reported"],
                    ["Snapshots", formatNumber(backlinks.snapshots)],
                    ["Last fetched", backlinks.fetchedAt ? formatDateTime(backlinks.fetchedAt) : "—"],
                  ]}
                />
              </BreakdownPanel>

              <BreakdownPanel
                title="Content"
                icon="file"
                available={content.available}
                emptyText={content.latestCrawl?.active ? "Content crawl in progress…" : "No completed content crawl yet."}
                onOpen={() => navigate(`${basePath}/content`)}
                openLabel="Open Content"
                footer={<LatestCrawlLine crawl={content.latestCrawl} lastCompletedAt={content.lastCompletedAt} />}
              >
                <KeyValues
                  rows={[
                    ["Content pages", formatNumber(content.contentPages)],
                    ["Pages with issues", formatNumber(content.pagesWithIssues)],
                    ["Average content score", content.averageScore != null ? content.averageScore : "—"],
                  ]}
                />
              </BreakdownPanel>
            </section>

            <KeywordPerformancePanel
              key={`kw-${parsedClientId}-${parsedProjectId}`}
              clientId={parsedClientId}
              projectId={parsedProjectId}
              refreshKey={refreshKey}
              onOpen={() => navigate(`${basePath}/keywords`)}
            />
            <TechnicalPerformancePanel
              key={`tc-${parsedClientId}-${parsedProjectId}`}
              clientId={parsedClientId}
              projectId={parsedProjectId}
              refreshKey={refreshKey}
              onOpen={() => navigate(`${basePath}/technical`)}
            />

            {overview.generatedAt && (
              <p className="muted" style={{ fontSize: 12, marginTop: 12 }}>Updated {formatDateTime(overview.generatedAt)}</p>
            )}
          </>
        )
      ) : null}
    </div>
  );
}
