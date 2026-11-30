import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { useDocumentHead } from "../hooks/useDocumentHead";
import Icon from "../components/Icon";
import DataTable, { RowActionsMenu } from "../components/DataTable";
import { FaArrowLeft } from "react-icons/fa6";
import { IoSearch } from "react-icons/io5";
import { seoClientsAPI, seoBacklinksAPI } from "../services/api";
import { formatDate, idFromParam, slugify } from "../utils/helpers";
import { buildSeoBacklinkReportBlob } from "../utils/seoBacklinkReport";

/* ═════BACKLINKS ══════════════════ */

const BACKLINK_TABS = [
  { key: "all", label: "All Backlinks" },
  { key: "new", label: "New" },
  { key: "lost", label: "Lost" },
  { key: "high", label: "High Quality" },
  { key: "low", label: "Low Quality" },
];

const COMPARISON_REASON_MESSAGES = {
  first_search: "Run another search later to compare with this one.",
  previous_list_incomplete: "The previous search returned a partial list, so new domains can't be confirmed.",
  current_list_incomplete: "The latest search returned a partial list, so lost domains can't be confirmed.",
};

const RATING_COLORS = {
  "very high": "#12a5c3",
  high: "#0990ab",
  medium: "#7658dd",
  moderate: "#7658dd",
  low: "#fba403",
  "very low": "#c94c4c",
};
const FALLBACK_COLORS = ["#12a5c3", "#0990ab", "#7658dd", "#fba403", "#c94c4c", "#6b7280"];
const NOT_RATED = "Not rated";

function ratingLabel(value) {
  return value || NOT_RATED;
}

function ratingKey(value) {
  return ratingLabel(value).toLowerCase();
}

function formatNumber(value) {
  return value == null ? "—" : Number(value).toLocaleString();
}

function formatScore(value) {
  if (value == null) return "—";
  return Number.isInteger(value) ? String(value) : Number(value).toFixed(2);
}

async function downloadBacklinkReport(projectName, data, client) {
  const blob = await buildSeoBacklinkReportBlob(data, client);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${slugify(projectName || "project")}-seo-backlink-report.docx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function formatChange(value, suffix = "vs previous search") {
  if (value == null) return null;
  if (value === 0) return `No change ${suffix}`;
  return `${value > 0 ? "+" : ""}${value.toLocaleString()} ${suffix}`;
}

function changeType(value) {
  if (value == null || value === 0) return "neutral";
  return value > 0 ? "positive" : "negative";
}

function comparisonMessage(part) {
  if (!part || part.available) return "";
  return COMPARISON_REASON_MESSAGES[part.reason] || "Comparison is not available.";
}

// Builds a CSS conic-gradient string from { value, color } items for the
// pure-CSS donut charts (same technique as the Admins → Workspace Overview donut).
function buildConicGradient(items) {
  const total = items.reduce((sum, i) => sum + i.value, 0) || 1;
  let cursor = 0;
  const stops = items.map((item) => {
    const start = (cursor / total) * 100;
    cursor += item.value;
    const end = (cursor / total) * 100;
    return `${item.color} ${start}% ${end}%`;
  });
  return `conic-gradient(${stops.join(", ")})`;
}

function BacklinkDonutCard({ title, subtitle, items, totalLabel, emptyMessage }) {
  const total = items.reduce((sum, i) => sum + i.value, 0);
  return (
    <article className="panel">
      <h2>{title}</h2>
      <p className="muted panel-subtitle">{subtitle}</p>
      {items.length === 0 ? (
        <p className="muted">{emptyMessage}</p>
      ) : (
        <div className="donut-row">
          <div className="donut-chart" style={{ background: buildConicGradient(items) }}>
            <div className="donut-chart-center">
              <strong>{total.toLocaleString()}</strong>
              <span>{totalLabel}</span>
            </div>
          </div>
          <ul className="donut-legend">
            {items.map((item) => (
              <li key={item.key}>
                <span className="donut-legend-dot" style={{ background: item.color }} />
                {item.label} <strong>{item.value.toLocaleString()}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}

function RatingBadge({ value }) {
  return <span className={`badge quality-${ratingKey(value).replace(/\s+/g, "-")}`}>{ratingLabel(value)}</span>;
}

function BacklinkStatusBadge({ row }) {
  if (row.isLost) return <span className="badge backlink-status-lost">Lost</span>;
  if (row.isNew === true) return <span className="badge backlink-status-active">New</span>;
  if (row.isNew === false) return <span className="badge backlink-status-active">Active</span>;
  return <span className="muted">—</span>;
}

function BacklinksHistoryModal({ seoProjectId, clientId, onClose }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    seoBacklinksAPI.snapshots(seoProjectId, clientId)
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data) ? data : [];
        setItems(list.filter((h) => h.seoProjectId === seoProjectId));
      })
      .catch((e) => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [seoProjectId, clientId]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal backlinks-history-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2><Icon name="history" /> Backlink History</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="modal-body">
          <p className="muted">Saved Crawly searches for this project, newest first.</p>
          {loading ? (
            <p className="muted">Loading history…</p>
          ) : error ? (
            <p style={{ color: "var(--danger)" }}>{error}</p>
          ) : items.length === 0 ? (
            <p className="muted">No backlink searches saved yet.</p>
          ) : (
            <ul className="backlinks-history-list">
              {items.map((h) => (
                <li key={h.id} className="backlinks-history-item">
                  <span className="backlinks-history-date">{formatDate(h.fetchedAt)}</span>
                  <span className="backlinks-history-total">
                    <strong>{formatNumber(h.totalBacklinks)}</strong> backlinks
                    {" · "}
                    {formatNumber(h.totalReferringDomains)} domains
                    {" · "}
                    Authority {formatScore(h.authorityScore)}
                    {h.previousSnapshotId && h.backlinksChange != null && (
                      <> ({h.backlinksChange > 0 ? "+" : ""}{h.backlinksChange} backlinks)</>
                    )}
                  </span>
                  {h.newCount != null && <span className="backlinks-history-new">+{h.newCount} new</span>}
                  {h.lostCount != null && <span className="backlinks-history-lost">-{h.lostCount} lost</span>}
                  {h.newCount == null && h.lostCount == null && (
                    <span className="muted">{h.previousSnapshotId ? "Partial comparison" : "First search"}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="modal-foot">
          <button type="button" className="btn secondary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

// Dedicated Backlinks page — reached via SeoProjectDashboardPage's Backlinks
// tab. Keeps its own client/project isolation so a Backlinks URL for one
// project can never surface another project's data.
export default function SeoBacklinksPage() {
  const { clientId, projectId } = useParams();
  const parsedClientId = idFromParam(clientId);
  const parsedProjectId = idFromParam(projectId);
  const navigate = useNavigate();

  const { getSeoProjectForClient } = useApp();

  const [client, setClient] = useState(null);
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [snapshot, setSnapshot] = useState(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setClient(null);
    setProject(null);
    setSnapshot(null);
    setSearchError("");
    Promise.all([
      seoClientsAPI.getOne(parsedClientId),
      getSeoProjectForClient(parsedClientId, parsedProjectId),
    ])
      .then(async ([c, p]) => {
        if (cancelled) return;
        setClient(c);
        setProject(p);
        if (p && p.id === parsedProjectId) {
          try {
            const latest = await seoBacklinksAPI.latest(parsedProjectId, parsedClientId);
            if (!cancelled && latest && latest.seoProjectId === parsedProjectId) setSnapshot(latest);
          } catch (e) {
            if (!cancelled) setSearchError(e.message);
          }
        }
      })
      .catch((e) => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [parsedClientId, parsedProjectId]);

  useDocumentHead(
    project ? `${project.name} — Backlinks` : "Backlinks",
    project && client ? `Backlink profile for ${project.name} (${client.name}).` : undefined
  );

  const basePath = `/seo/clients/${parsedClientId}/projects/${parsedProjectId}`;

  const [tab, setTab] = useState("all");
  const [query, setQuery] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const [excludedRatings, setExcludedRatings] = useState(() => new Set());
  const [historyOpen, setHistoryOpen] = useState(false);

  const filterRef = useRef(null);

  useEffect(() => {
    if (!filterOpen) return;
    const handleOutside = (e) => {
      if (filterRef.current && !filterRef.current.contains(e.target)) setFilterOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [filterOpen]);

  const handleFindBacklinks = async () => {
    if (!project?.websiteUrl || searching) return;
    setSearching(true);
    setSearchError("");
    try {
      const result = await seoBacklinksAPI.search({ seoProjectId: parsedProjectId, clientId: parsedClientId });
      if (result && result.seoProjectId === parsedProjectId) {
        setSnapshot(result);
        setTab("all");
      }
    } catch (e) {
      setSearchError(e.message || "Backlink search failed.");
    } finally {
      setSearching(false);
    }
  };

  const handleExportReport = async () => {
    if (exporting) return;
    setExporting(true);
    setExportError("");
    try {
      const data = await seoBacklinksAPI.report(parsedProjectId, parsedClientId);
      if (!data || data.project?.id !== parsedProjectId) throw new Error("Report data does not match this project.");
      await downloadBacklinkReport(data.project.name, data, client);
    } catch (e) {
      setExportError(e.message || "Could not generate the report.");
    } finally {
      setExporting(false);
    }
  };

  const rows = useMemo(
    () => (snapshot?.backlinks || []).filter((r) => r.seoProjectId === parsedProjectId),
    [snapshot, parsedProjectId]
  );

  const lostRows = useMemo(
    () => (snapshot?.lostBacklinks || []).filter((r) => r.seoProjectId === parsedProjectId),
    [snapshot, parsedProjectId]
  );

  const comparison = snapshot?.comparison || null;

  const ratingOptions = useMemo(() => {
    const seen = new Map();
    rows.forEach((r) => {
      const key = ratingKey(r.domainRating);
      if (!seen.has(key)) seen.set(key, ratingLabel(r.domainRating));
    });
    return [...seen.entries()].map(([key, label]) => ({ key, label }));
  }, [rows]);

  const toggleRating = (key) => {
    setExcludedRatings((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const clearFilters = () => setExcludedRatings(new Set());

  const activeFilterCount = ratingOptions.filter((o) => excludedRatings.has(o.key)).length;
  const filtersActive = activeFilterCount > 0;

  const qualityItems = useMemo(() => {
    const counts = new Map();
    rows.forEach((r) => {
      const key = ratingKey(r.domainRating);
      const entry = counts.get(key) || { key, label: ratingLabel(r.domainRating), value: 0 };
      entry.value += 1;
      counts.set(key, entry);
    });
    return [...counts.values()].map((item, i) => ({
      ...item,
      color: RATING_COLORS[item.key] || FALLBACK_COLORS[i % FALLBACK_COLORS.length],
    }));
  }, [rows]);

  const summaryCards = useMemo(() => {
    if (!snapshot) return [];
    const newPart = comparison?.newDomains;
    const lostPart = comparison?.lostDomains;
    return [
      {
        key: "total", label: "Total Backlinks", value: formatNumber(snapshot.totalBacklinks),
        trend: formatChange(comparison?.backlinksChange) || (snapshot.totalBacklinks == null ? "Not provided by Crawly" : "Reported by Crawly"),
        trendType: changeType(comparison?.backlinksChange), icon: "link", bg: "#0990ab", color: "#fff",
      },
      {
        key: "domains", label: "Referring Domains", value: formatNumber(snapshot.totalReferringDomains ?? rows.length),
        trend: formatChange(comparison?.referringDomainsChange) || (snapshot.totalReferringDomains == null ? "Domains in this result" : "Reported by Crawly"),
        trendType: changeType(comparison?.referringDomainsChange), icon: "globe", bg: "#7658dd", color: "#fff",
      },
      {
        key: "new", label: "New Referring Domains", value: newPart?.available ? formatNumber(newPart.count) : "—",
        trend: newPart?.available ? `Since ${formatDate(comparison.previousFetchedAt)}` : comparisonMessage(newPart),
        trendType: newPart?.available && newPart.count > 0 ? "positive" : "neutral", icon: "plus", bg: "#12a5c3", color: "#fff",
      },
      {
        key: "lost", label: "Lost Referring Domains", value: lostPart?.available ? formatNumber(lostPart.count) : "—",
        trend: lostPart?.available ? `Since ${formatDate(comparison.previousFetchedAt)}` : comparisonMessage(lostPart),
        trendType: lostPart?.available && lostPart.count > 0 ? "negative" : "neutral", icon: "alert", bg: "#c94c4c", color: "#fff",
      },
      {
        key: "authority", label: "Authority Score", value: formatScore(snapshot.authorityScore),
        trend: formatChange(comparison?.authorityScoreChange) || (snapshot.authorityScore == null ? "Not provided by Crawly" : "Reported by Crawly"),
        trendType: changeType(comparison?.authorityScoreChange), icon: "chart", bg: "#fba403", color: "#fff",
      },
    ];
  }, [snapshot, comparison, rows]);

  const topDomains = useMemo(() => rows.slice(0, 5), [rows]);

  const tabRows = useMemo(() => {
    if (tab === "new") return comparison?.newDomains?.available ? rows.filter((r) => r.isNew === true) : [];
    if (tab === "lost") return comparison?.lostDomains?.available ? lostRows : [];
    if (tab === "high") return rows.filter((r) => ratingKey(r.domainRating).includes("high"));
    if (tab === "low") return rows.filter((r) => ratingKey(r.domainRating).includes("low"));
    return rows;
  }, [tab, rows, lostRows, comparison]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tabRows.filter((row) => {
      if (tab !== "lost" && excludedRatings.has(ratingKey(row.domainRating))) return false;
      if (q && !row.sourceDomain.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [tabRows, tab, query, excludedRatings]);

  let tableEmptyMessage = "No backlinks match these filters.";
  if (tab === "new" && !comparison?.newDomains?.available) tableEmptyMessage = comparisonMessage(comparison?.newDomains);
  else if (tab === "lost" && !comparison?.lostDomains?.available) tableEmptyMessage = comparisonMessage(comparison?.lostDomains);
  else if (tab === "new" && tabRows.length === 0) tableEmptyMessage = "No new referring domains since the previous search.";
  else if (tab === "lost" && tabRows.length === 0) tableEmptyMessage = "No referring domains lost since the previous search.";
  else if ((tab === "high" || tab === "low") && tabRows.length === 0) tableEmptyMessage = `No ${tab === "high" ? "high" : "low"} rated domains in this result.`;

  const columns = [
    {
      key: "sourceDomain",
      header: "Referring Domain",
      render: (r) => <span className="backlinks-cell-domain">{r.sourceDomain}</span>,
    },
    {
      key: "linkCount",
      header: "Links",
      render: (r) => (
        <span>
          {formatNumber(r.linkCount)}
          {r.linkCountChange ? (
            <span className={`stat-sub ${changeType(r.linkCountChange)}`} style={{ marginLeft: 6 }}>
              {r.linkCountChange > 0 ? "+" : ""}{r.linkCountChange}
            </span>
          ) : null}
        </span>
      ),
    },
    { key: "domainRating", header: "Domain Rating", render: (r) => <RatingBadge value={r.domainRating} /> },
    { key: "pageRankRank", header: "PageRank Rank", render: (r) => formatNumber(r.pageRankRank) },
    { key: "status", header: "Status", render: (r) => <BacklinkStatusBadge row={r} /> },
    {
      key: "actions",
      header: "Actions",
      render: (r) => (
        <RowActionsMenu
          extraItems={[
            {
              key: "domain",
              label: "Visit Referring Domain",
              icon: "globe",
              onClick: () => window.open(`https://${r.sourceDomain}`, "_blank", "noopener,noreferrer"),
            },
          ]}
        />
      ),
    },
  ];

  if (loading) return <div className="empty">Loading project…</div>;
  if (error) return <div className="empty" style={{ color: "var(--danger)" }}>{error}</div>;
  if (!client) return <div className="empty">Client not found.</div>;
  if (!project) return <div className="empty">Project not found for this client.</div>;

  const hasWebsiteUrl = Boolean(project.websiteUrl);
  const noBacklinks = snapshot && rows.length === 0;
  const partialList = snapshot && !snapshot.isCompleteList && snapshot.listedReferringDomains != null;

  return (
    <>
      <section className="page-head">
        <div>
          <button
            type="button"
            className="link-action"
            onClick={() => navigate(basePath)}
            style={{ marginBottom: 8 }}
          >
            <span style={{ marginRight: 4 }}><FaArrowLeft /></span> Back to {project.name}
          </button>
          <p className="muted">
            Client: <strong>{client.name}</strong>
            {" · "}
            Project: <strong>{project.name}</strong>
          </p>
        </div>
      </section>

      <div className="backlinks-head">
        <div>
          <h1>Backlinks</h1>
          <p className="muted">Discover, monitor and analyze backlinks for better SEO performance.</p>
        </div>
        <div className="toolbar backlinks-toolbar">
          <span className="badge type backlinks-project-chip" title="Selected SEO project">
            <Icon name="globe" /> {project?.websiteUrl || project?.name || "—"}
          </span>
          <button
            type="button"
            className="btn secondary"
            onClick={handleFindBacklinks}
            disabled={!hasWebsiteUrl || searching}
          >
            <Icon name="search" /> {searching ? "Searching…" : "Search Backlinks"}
          </button>
          <button type="button" className="btn secondary" onClick={handleExportReport} disabled={exporting}>
            <Icon name="download" /> {exporting ? "Generating…" : "Export Report (DOCX)"}
          </button>
          <button type="button" className="btn secondary" onClick={() => setHistoryOpen(true)}>
            <Icon name="history" /> View History
          </button>
        </div>
      </div>

      {/* ── 1. Website URL search card ── */}
      <article className="panel backlinks-search-card">
        <label className="backlinks-search-label" htmlFor="backlinks-url-input">Website URL</label>
        <div className="backlinks-search-row">
          <input
            id="backlinks-url-input"
            type="text"
            placeholder="No website URL set for this project"
            value={project.websiteUrl || ""}
            readOnly
            onKeyDown={(e) => { if (e.key === "Enter") handleFindBacklinks(); }}
          />
          <button type="button" className="btn" onClick={handleFindBacklinks} disabled={!hasWebsiteUrl || searching}>
            <IoSearch /> {searching ? "Searching…" : "Find Backlinks"}
          </button>
        </div>
        <p className="muted backlinks-search-helper">
          {searching
            ? "Fetching the latest backlinks from Crawly. This can take a few seconds…"
            : "Backlinks are fetched for this project's saved website URL. Update the URL from the project settings."}
        </p>
        {exportError && (
          <p className="backlinks-search-helper" style={{ color: "var(--danger)" }} role="alert">
            {exportError}
          </p>
        )}
        {searchError && (
          <p className="backlinks-search-helper" style={{ color: "var(--danger)" }} role="alert">
            {searchError}
          </p>
        )}
      </article>

      {!snapshot ? (
        <article className="panel backlinks-empty-state">
          <div className="backlinks-empty-icon"><Icon name="link" /></div>
          <h3>{searching ? "Fetching backlinks…" : "No backlinks analyzed yet"}</h3>
          <p className="muted">
            {hasWebsiteUrl
              ? "Click Find Backlinks to fetch real backlink data for this project."
              : "Add a website URL to this project to search backlinks."}
          </p>
        </article>
      ) : (
        <>
          <p className="muted">
            Last searched {formatDate(snapshot.fetchedAt)} for <strong>{snapshot.domain}</strong>
            {snapshot.pageRankRank != null && <> · PageRank rank {formatNumber(snapshot.pageRankRank)}</>}
            {partialList && (
              <> · Crawly listed {formatNumber(snapshot.returnedDomains)} of {formatNumber(snapshot.listedReferringDomains)} referring domains</>
            )}
          </p>

          {/* ── 2. Summary cards ── */}
          <section className="dashboard-grid backlinks-summary-grid">
            {summaryCards.map((s) => (
              <div className="stat-card" key={s.key}>
                <div className="stat-card-top">
                  <div className="icon-label">
                    <span className="stat-icon" style={{ background: s.bg, color: s.color }}>
                      <Icon name={s.icon} />
                    </span>
                    <span className="stat-label">{s.label}</span>
                  </div>
                </div>
                <strong className="stat-value">{s.value}</strong>
                <span className={`stat-sub ${s.trendType}`}>{s.trend}</span>
              </div>
            ))}
          </section>

          {noBacklinks ? (
            <article className="panel backlinks-empty-state">
              <div className="backlinks-empty-icon"><Icon name="link" /></div>
              {snapshot.totalReferringDomains ? (
                <>
                  <h3>Referring domain list not returned</h3>
                  <p className="muted">
                    Crawly reported {formatNumber(snapshot.totalReferringDomains)} referring domains for {snapshot.domain} but did not list them in this search.
                  </p>
                </>
              ) : (
                <>
                  <h3>No backlinks found</h3>
                  <p className="muted">Crawly found no referring domains for {snapshot.domain} in this search.</p>
                </>
              )}
            </article>
          ) : (
            <>
              {/* ── 3. Backlink type / quality / top domains ── */}
              <section className="backlinks-charts-grid">
                <BacklinkDonutCard
                  title="Backlink Types"
                  subtitle="Dofollow, nofollow, sponsored and UGC links."
                  items={[]}
                  totalLabel="Links"
                  emptyMessage="Crawly does not provide link type data."
                />
                <BacklinkDonutCard
                  title="Link Quality Distribution"
                  subtitle="Referring domains grouped by Crawly domain rating."
                  items={qualityItems}
                  totalLabel="Domains"
                  emptyMessage="No domain ratings returned."
                />
                <article className="panel">
                  <div className="section-title with-action">
                    <h2>Top Referring Domains</h2>
                    <button type="button" className="link-action" onClick={() => setTab("all")}>View All</button>
                  </div>
                  <p className="muted panel-subtitle">Domains sending the most backlinks to this project.</p>
                  <ul className="backlinks-domain-list">
                    {topDomains.map((d) => (
                      <li key={d.id}>
                        <span className="backlinks-domain-name"><Icon name="globe" /> {d.sourceDomain}</span>
                        <span className="backlinks-domain-meta">
                          <span className="badge type">{formatNumber(d.linkCount)} links</span>
                          <span className="muted">{ratingLabel(d.domainRating)}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </article>
              </section>

              {/* ── 4/5. Backlink table with tabs, search, filters, pagination ── */}
              <div className="tabs backlinks-tabs">
                {BACKLINK_TABS.map((t) => (
                  <button key={t.key} type="button" className={tab === t.key ? "active" : ""} onClick={() => setTab(t.key)}>
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="backlinks-table-toolbar">
                <div className="backlinks-table-search">
                  <Icon name="search" />
                  <input
                    type="text"
                    placeholder="Search referring domains…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
                <div className="backlinks-filter" ref={filterRef}>
                  <button
                    type="button"
                    className={`btn secondary${filtersActive ? " active" : ""}`}
                    onClick={() => setFilterOpen((v) => !v)}
                    aria-haspopup="true"
                    aria-expanded={filterOpen}
                  >
                    <Icon name="filter" /> Filters
                    {filtersActive && <span className="backlinks-filter-count">{activeFilterCount}</span>}
                  </button>

                  {filterOpen && (
                    <div className="backlinks-filter-panel">
                      <div className="backlinks-filter-group">
                        <span className="backlinks-filter-group-title">Domain Rating</span>
                        {ratingOptions.map((option) => (
                          <label key={option.key} className="backlinks-filter-option">
                            <input
                              type="checkbox"
                              checked={!excludedRatings.has(option.key)}
                              onChange={() => toggleRating(option.key)}
                            />
                            {option.label}
                          </label>
                        ))}
                      </div>
                      <div className="backlinks-filter-actions">
                        <button type="button" className="link-action" onClick={clearFilters}>Clear</button>
                        <button type="button" className="btn small" onClick={() => setFilterOpen(false)}>Apply</button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <DataTable
                columns={columns}
                data={filteredRows}
                itemLabel="backlinks"
                pageSize={5}
                hideViewToggle
                emptyMessage={tableEmptyMessage}
              />
            </>
          )}
        </>
      )}

      {historyOpen && (
        <BacklinksHistoryModal
          seoProjectId={parsedProjectId}
          clientId={parsedClientId}
          onClose={() => setHistoryOpen(false)}
        />
      )}
    </>
  );
}
